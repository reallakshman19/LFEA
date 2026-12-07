#!/usr/bin/env node
/**
 * Friction in derived support loads (step 3 of docs/NEXT-5-STEPS-2026-12-06.md).
 *
 * Support friction acts through per-solve support springs and forces, not
 * model constraints, so its reactions sit at DOFs a derived support does not
 * map. Until 2026-12-06 interface recovery read only the mapped DOFs and Fa,
 * Fl and Fv left the friction force out. Now the support publication passes
 * the case's friction slots (sealed in the raw batch's active-set record) to
 * recovery, which adds them to the support at that node.
 *
 * FLOADS-01  BM4 CASE 17 (SUS) with friction: every derived support's Fa, Fl
 *            and Fv equal its node reaction, and at 20030 the friction load
 *            along the pipe is CAESAR's (FX -2086 N) within 2%.
 * FLOADS-02  Friction off: no slots, and the support loads still equal the
 *            node reactions (nothing else moved).
 * FLOADS-03  Recovery: an empty slot list gives the recovery without one,
 *            hash for hash; a malformed slot or one the execution does not
 *            report is refused.
 * FLOADS-04  Results says the friction force is in Fa, Fl and Fv.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recoverLinearPipingInterfaceLoads } from '../src/core/linear-piping-interface/index.js';
import { LFEA_DERIVED_SUPPORT_REVIEWER, deriveLfeaSupportAuthorityInput } from '../src/lfea/derived-support-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { buildLfeaNativeSupportCaseChains } from '../src/lfea/native-support-publication-case-chain.js';
import { createLfeaNativeSupportPublicationAuthority } from '../src/lfea/native-support-publication-authority.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

const BM4 = 'benchmarks/LFEA/BM4/InputXML_BM4.xml';
const CASE = 'IXP-WP';
const CAESAR_20030_FX = -2086;
const TRANSLATIONS = ['UX', 'UY', 'UZ'];

function run(supportFriction) {
  let preFlight = prepareLinearPipingInputXmlPreFlight(
    createLinearPipingInputXmlIntake({ fileName: 'InputXML_BM4.xml', content: readFileSync(BM4, 'utf8') }, { requestedCaseIds: [CASE] }),
  );
  assert.notEqual(preFlight.status, 'BLOCK');
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
      approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Friction support loads check.',
    });
  }
  const executionState = createLfeaNativeExecutionAuthority({ supportFriction }).run(preFlight, { requestedCaseIds: [CASE] });
  const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
  const support = createLfeaNativeSupportPublicationAuthority();
  const staged = support.stage(preFlight, deriveLfeaSupportAuthorityInput(preFlight));
  support.authorize(preFlight, {
    reviewerIdentity: LFEA_DERIVED_SUPPORT_REVIEWER,
    reason: 'Friction support loads check.',
    acceptedAuthoritySemanticHash: staged.authority.semanticHash,
  });
  const published = support.publish(preFlight, executionState, resultsState);
  const [publication] = published.publications;
  assert.equal(publication.caseId, CASE);
  const [chain] = buildLfeaNativeSupportCaseChains(preFlight, executionState, resultsState);
  return { preFlight, executionState, resultsState, published, publication, chain, authority: published.authority };
}

/** Node reactions, translations summed per DOF (a restraint and a friction spring on one node add). */
function nodeReactions(execution) {
  const out = new Map();
  for (const row of execution.reactions) {
    if (!TRANSLATIONS.includes(row.dof)) continue;
    const node = out.get(row.nodeId) ?? { UX: 0, UY: 0, UZ: 0 };
    node[row.dof] += row.value;
    out.set(row.nodeId, node);
  }
  return out;
}

/** Each support's Fa, Fl, Fv (global X, Z, Y for derived supports) against its node reaction. */
function compareWithReactions(state, label) {
  const reactions = nodeReactions(state.executionState.execution.caseExecutions.find((row) => row.caseId === CASE).execution);
  let compared = 0;
  let withFriction = 0;
  const slotNodes = new Set(state.chain.supportInputSlots.map((slot) => slot.nodeId));
  for (const action of state.publication.publication.actions) {
    const reaction = reactions.get(action.nodeId);
    assert.ok(reaction, `${label}: ${action.nodeId} has a reaction`);
    const pairs = [[action.fAxial, reaction.UX, 'Fa/X'], [action.fVertical, reaction.UY, 'Fv/Y'], [action.fLateral, reaction.UZ, 'Fl/Z']];
    for (const [ours, node, name] of pairs) {
      assert.ok(Math.abs(Math.abs(ours) - Math.abs(node)) <= 1e-9 * Math.max(1, Math.abs(node)),
        `${label}: ${action.nodeId} ${name} ${ours} against node reaction ${node}`);
    }
    compared += 1;
    if (slotNodes.has(action.nodeId) && (Math.abs(reaction.UX) > 1 || Math.abs(reaction.UZ) > 1)) withFriction += 1;
  }
  return { compared, withFriction, reactions };
}

// FLOADS-01 ------------------------------------------------------------------
const on = run(undefined);
const caseRecord = on.executionState.execution.unilateralActiveSet.cases.find((row) => row.caseId === CASE);
assert.equal(caseRecord.friction.status, 'CONVERGED');
assert.ok(on.chain.supportInputSlots.length > 0, 'the case carries friction slots');
const onCompare = compareWithReactions(on, 'friction on');
assert.ok(onCompare.withFriction >= 20, `friction loads reach the derived supports (${onCompare.withFriction})`);
const at20030 = on.publication.publication.actions.find((row) => row.nodeId.endsWith('20030'));
assert.ok(at20030, 'BM4 has a derived support at 20030');
assert.ok(Math.abs(Math.abs(at20030.fAxial) - Math.abs(CAESAR_20030_FX)) / Math.abs(CAESAR_20030_FX) < 0.02,
  `20030 Fa ${at20030.fAxial} N against CAESAR FX ${CAESAR_20030_FX} N`);
// 20030 holds X and has a Z gap the friction run leaves open: friction acts
// along Z, a DOF the support maps. At a plain +Y support it acts along X and Z,
// which the support does not map; those are the reactions recovery adds.
const added = on.publication.interfaceRecovery.results
  .filter((row) => row.formulaIds.includes('SUPPORT_INPUT_REACTIONS_ADDED_AT_INTERFACE_NODE'));
assert.ok(added.length >= 10, `recovery adds friction reactions at supports that do not map them (${added.length})`);
for (const row of added) {
  const lateral = row.sourceReactionDofs.filter((entry) => entry.dof !== 'UY');
  assert.ok(lateral.length > 0, `${row.nodeId}: an added friction reaction is listed`);
}
console.log(`LFEA-FLOADS-01 PASS BM4 CASE 17: ${onCompare.compared} derived supports equal their node reactions, ${onCompare.withFriction} carrying friction (${added.length} through added reactions); 20030 Fa ${at20030.fAxial.toFixed(0)} N (CAESAR FX ${CAESAR_20030_FX})`);

// FLOADS-02 ------------------------------------------------------------------
const off = run(false);
assert.equal(off.chain.supportInputSlots.length, 0, 'friction off: no slots');
const offCompare = compareWithReactions(off, 'friction off');
assert.ok(off.publication.interfaceRecovery.results.every((row) => !row.formulaIds.includes('SUPPORT_INPUT_REACTIONS_ADDED_AT_INTERFACE_NODE')));
console.log(`LFEA-FLOADS-02 PASS friction off: no slots, ${offCompare.compared} derived supports equal their node reactions`);

// FLOADS-03 ------------------------------------------------------------------
const base = { interfaceSet: on.authority.interfaceSet, analysisResult: on.chain.analysisResult, loadCase: on.chain.loadCase };
const without = recoverLinearPipingInterfaceLoads(base);
const empty = recoverLinearPipingInterfaceLoads({ ...base, supportInputSlots: [] });
assert.equal(empty.semanticHash, without.semanticHash, 'an empty slot list is the recovery without one');
const withSlots = recoverLinearPipingInterfaceLoads({ ...base, supportInputSlots: on.chain.supportInputSlots });
assert.equal(withSlots.semanticHash, on.publication.interfaceRecovery.semanticHash, 'the publication used the case\'s slots');
assert.notEqual(withSlots.semanticHash, without.semanticHash);
const refused = (slots, code) => assert.throws(
  () => recoverLinearPipingInterfaceLoads({ ...base, supportInputSlots: slots }),
  (error) => error?.code === code,
  code,
);
refused([{ nodeId: at20030.nodeId, dof: 'RX' }], 'PIPING_INTERFACE_SUPPORT_INPUT_INVALID');
refused([{ nodeId: 'NO-SUCH-NODE', dof: 'UX' }], 'PIPING_INTERFACE_REACTION_MISSING');
assert.throws(() => recoverLinearPipingInterfaceLoads({ ...base, supportInputSlots: [{ nodeId: at20030.nodeId }] }));
assert.throws(() => recoverLinearPipingInterfaceLoads({ ...base, extra: [] }));
console.log('LFEA-FLOADS-03 PASS an empty slot list changes nothing; malformed or unreported slots are refused');

// FLOADS-04 ------------------------------------------------------------------
const view = readFileSync('src/lfea/native-results-view.js', 'utf8');
assert.match(view, /is included in Fa, Fl and Fv, as in the node reactions/u);
assert.doesNotMatch(view, /not in Fa, Fl and Fv/u);
console.log('LFEA-FLOADS-04 PASS Results says the friction force is in Fa, Fl and Fv');

console.log(JSON.stringify({
  check: 'lfea-friction-support-loads', status: 'PASS', supports: onCompare.compared, withFriction: onCompare.withFriction,
  fa20030: Number(at20030.fAxial.toFixed(1)),
}));
