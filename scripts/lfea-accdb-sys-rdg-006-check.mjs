#!/usr/bin/env node
/**
 * A large CAESAR II export run end to end through the app's own path: load,
 * pre-flight, solve, B31. The model (benchmarks/LFEA/CAESAR_ACCDB/
 * SYS-RDG-006-2.accdb, 438 elements, 143 restraints) is client data and is not
 * committed, so this check skips where the file is absent (CI). Run it locally
 * after changing the ACCDB adapter, the tee stage or the thermal default:
 *
 *   node scripts/lfea-accdb-sys-rdg-006-check.mjs     (about 4 minutes)
 *
 * Before 2026-12-03 the model stopped three ways: a CNODE anchor between two
 * coincident nodes, an A516 plate material with no thermal coefficient (which
 * threw), and two elements with a welding tee at each end. Each now reads as
 * a labelled default (scripts/lfea-cnode-tee-thermal-defaults-check.mjs runs
 * them on BM4_L in CI). Checked here on the real model:
 *   - the pre-flight is not BLOCK, and the app's default cases are W, WP, WPT;
 *   - the anchor 70 to 71 is joined, and the tees at both ends are named;
 *   - the tee stage makes exactly the rigid joins the import finding names;
 *   - all three cases solve, and B31 sustained and expansion checks publish;
 *   - the vertical support load matches CAESAR's sustained case (CASE 8,
 *     W+P1) within 0.5%, leaving out CAESAR's load on the joining anchor 70,
 *     which here is inside the joint.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { teesAtBothEnds } from '../src/core/geometry/adapters/tee-at-both-ends.js';
import { compileInputXmlProductionBranchModifiers } from '../src/core/linear-piping-analysis-consumer/inputxml-production-branch-modifiers.js';
import { LinearPipingInputXmlSourceWorkflowController } from '../src/workspace/linear-piping-inputxml-source-workflow.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { lfeaBranchFactorAuthorityForIntake } from '../src/workspace/lfea-bend-factor-authority-control.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';

const MODEL = 'benchmarks/LFEA/CAESAR_ACCDB/SYS-RDG-006-2.accdb';
if (!existsSync(MODEL)) {
  console.log(JSON.stringify({ check: 'lfea-accdb-sys-rdg-006', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: MODEL }));
  process.exit(0);
}
const bytes = readFileSync(MODEL);
const started = Date.now();

// --- Load and pre-flight, as the app does ------------------------------------
const controller = new LinearPipingInputXmlSourceWorkflowController({ append() {} }, { createElement() {} }, {});
await controller.loadAccdbFile({
  name: 'SYS-RDG-006-2.accdb',
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});
assert.equal(controller.error ?? '', '', `The model must load: ${controller.error}`);
// This model was run in CAESAR with Bourdon NONE (its installation default),
// chosen on the Model tab in the app (src/workspace/lfea-bourdon-setting.js).
controller.setBourdonMode('NONE');
assert.equal(controller.error ?? '', '', `Bourdon NONE must re-run the pre-flight: ${controller.error}`);
let preFlight = controller.getPreFlight();
assert.notEqual(preFlight.status, 'BLOCK', 'The model must reach a runnable pre-flight.');
assert.deepEqual([...preFlight.preparation.requestedCaseIds], ['IXP-W', 'IXP-WP', 'IXP-WPT']);
const findings = preFlight.preparation.findings;
const finding = (code) => {
  const found = findings.find((row) => row.code === code);
  assert.ok(found, `Expected the ${code} finding.`);
  assert.equal(found.disposition, 'CONDITIONAL', `${code} is accepted before the run.`);
  return found;
};
const blocked = findings.filter((row) => row.disposition === 'BLOCKED' || row.status === 'BLOCK');
assert.deepEqual(blocked.map((row) => row.code), [], 'Nothing blocks.');
const anchor = finding('ACCDB_CONNECTED_ANCHOR_JOINED');
assert.match(anchor.message ?? anchor.detail ?? '', /70 to 71/u);
const tees = finding('TEE_FLEXIBILITY_AT_ONE_END_ONLY');
assert.match(tees.message ?? tees.detail ?? '', /1030-1050, 7740-7760/u);

// --- The tee stage joins rigidly exactly where the finding says ---------------
const { sourcePreparation, structuralPreparation } = preFlight.preparation.physicalPreparation;
const stage = compileInputXmlProductionBranchModifiers({
  sourcePreparation, structuralPreparation, factorAuthority: lfeaBranchFactorAuthorityForIntake(controller.intake),
});
const sourceOf = new Map(structuralPreparation.segmentBindings.map((row) => [row.elementId, row.sourceSegmentId]));
const nodeLabel = (id) => String(id).replace(/^\D+/u, '');
const stageJoins = stage.rigidJoins
  .map((row) => [sourceOf.get(row.elementId), nodeLabel(row.flexibleAtNodeId), nodeLabel(row.junctionNodeId)]).sort();
assert.deepEqual(stageJoins, [['ACCDB.E298', '7740', '7760'], ['ACCDB.E52', '1030', '1050']],
  'The stage keeps flexibility at 1030 and 7740 and joins 1050 and 7760 rigidly.');
assert.deepEqual(stageJoins, teesAtBothEnds(sourcePreparation.normalizedGeometry.segments)
  .map((row) => [row.segmentId, nodeLabel(row.flexibleAtNodeId), nodeLabel(row.rigidAtNodeId)]).sort(),
'The import rule names the same elements and ends as the stage.');

// --- Solve and check ---------------------------------------------------------
if (!preFlight.solveAuthorized) {
  preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Local end-to-end check of a large CAESAR export.',
  });
}
const executionAuthority = createLfeaNativeExecutionAuthority();
const executionState = executionAuthority.run(preFlight);
assert.equal(executionState.currentness, 'CURRENT', `All cases must solve: ${executionState.error ?? executionState.reason ?? ''}`);
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
const b31 = createLfeaNativeB31PublicationAuthority();
const b31Status = runLfeaPracticalB31Check({
  sourceController: { getPreFlight: () => preFlight },
  executionAuthority,
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => b31.publish(preFlight, executionState, resultsState),
}, { scMpa: 137.9, shMpa: 137.9 });
const sustainedChecks = Number(b31Status.match(/sustained check published: (\d+) check/u)?.[1]);
const expansionChecks = Number(b31Status.match(/expansion check: (\d+) check/u)?.[1]);
assert.ok(sustainedChecks > 0 && expansionChecks > 0, `B31 sustained and expansion checks publish: ${b31Status}`);

// --- Vertical support load against CAESAR's own output ----------------------
const verticalSupportLoad = (caseId) => executionState.execution.caseExecutions
  .find((row) => row.caseId === caseId).execution.reactions
  .filter((row) => row.dof === 'UY').reduce((sum, row) => sum + row.value, 0);
const output = await readAccdbNamedTables(new Uint8Array(bytes), ['OUTPUT_RESTRAINTS_SUMMARY'], []);
const caesarSustained = output.OUTPUT_RESTRAINTS_SUMMARY.rows
  .filter((row) => String(row.CASE).startsWith('CASE 8 (SUS)') && Math.round(row.NODE) !== 70)
  .reduce((sum, row) => sum - row.FY, 0);
assert.ok(caesarSustained > 2e5, `CAESAR CASE 8 read (${caesarSustained} N).`);
const lfeaSustained = verticalSupportLoad('IXP-WP');
const relative = lfeaSustained / caesarSustained - 1;
assert.ok(Math.abs(relative) < 0.005, `Vertical support load ${lfeaSustained.toFixed(0)} N vs CAESAR ${caesarSustained.toFixed(0)} N (${(100 * relative).toFixed(2)}%).`);

console.log(JSON.stringify({
  check: 'lfea-accdb-sys-rdg-006',
  status: 'PASS',
  seconds: Math.round((Date.now() - started) / 1000),
  preFlight: preFlight.status,
  rigidJoins: stage.rigidJoins.length,
  b31: { sustainedChecks, expansionChecks },
  verticalSupportLoadN: { lfea: Math.round(lfeaSustained), caesarCase8WithoutNode70: Math.round(caesarSustained), relative: +relative.toFixed(4) },
}));
