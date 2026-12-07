#!/usr/bin/env node
/**
 * The seismic occasional increment against CAESAR's, on the large CAESAR
 * export (client data, not in git; this skips where it is absent):
 *
 *   node --max-old-space-size=12288 scripts/lfea-b31-occasional-caesar-comparison.mjs
 *
 * CAESAR's occasional load is CASE 13-20 (W+T1+P1 +/- U, friction-free)
 * minus CASE 10 (W+T1+P1, friction-free). LFEA's is each IXP-WPT.<U> minus
 * the twin IXP-WPT.NF (both friction-free). The export stores no code
 * stresses (OUTPUT_STRESSES is empty), so the increment is compared where the
 * occasional stress comes from: the element end moments and forces. At every
 * element whose two end nodes are CAESAR's own, the size of the moment
 * increment |dM| and of the force increment |dF| (global axes; a size does
 * not depend on either program's sign convention) at both ends.
 *
 * A value is "inside" when it is within 5% of CAESAR's or within a floor: 1%
 * of the largest CAESAR value of that kind in the case. The app's own code
 * check then runs with the occasional checks, as the Code tab does, and the
 * governing occasional ratio is reported.
 *
 * PASS_MARKS are only ever raised (docs/HANDOVER.md, rule 2).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { LinearPipingInputXmlSourceWorkflowController } from '../src/workspace/linear-piping-inputxml-source-workflow.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { buildLfeaB31CodeSummary } from '../src/lfea/native-b31-summary.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';

const MODEL = 'benchmarks/LFEA/CAESAR_ACCDB/SYS-RDG-006-2.accdb';
if (!existsSync(MODEL)) {
  console.log(JSON.stringify({ check: 'lfea-b31-occasional-caesar-comparison', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: MODEL }));
  process.exit(0);
}
const SEISMIC = Object.freeze([
  ['PU1.PU2', 13], ['MU1.MU2', 14], ['PU1.MU2', 15], ['MU1.PU2', 16],
  ['PU2.PU3', 17], ['MU2.MU3', 18], ['PU2.MU3', 19], ['MU2.PU3', 20],
].map(([token, number]) => Object.freeze({ caseId: `IXP-WPT.${token}`, cii: `CASE ${number} (OPE)` })));
const TWIN = 'IXP-WPT.NF';
const CII_TWIN = 'CASE 10 (OPE)';
const CASES = ['IXP-WP', TWIN, ...SEISMIC.map((row) => row.caseId)];

/** Floors per case (element ends inside tolerance, of 868; the 2026-12-07 run). */
export const PASS_MARKS = Object.freeze({
  'IXP-WPT.PU1.PU2': { momentsInside: 716, forcesInside: 709 },
  'IXP-WPT.MU1.MU2': { momentsInside: 744, forcesInside: 688 },
  'IXP-WPT.PU1.MU2': { momentsInside: 715, forcesInside: 709 },
  'IXP-WPT.MU1.PU2': { momentsInside: 762, forcesInside: 693 },
  'IXP-WPT.PU2.PU3': { momentsInside: 578, forcesInside: 478 },
  'IXP-WPT.MU2.MU3': { momentsInside: 548, forcesInside: 502 },
  'IXP-WPT.PU2.MU3': { momentsInside: 542, forcesInside: 507 },
  'IXP-WPT.MU2.PU3': { momentsInside: 572, forcesInside: 496 },
});

const bytes = readFileSync(MODEL);
const started = Date.now();
const controller = new LinearPipingInputXmlSourceWorkflowController({ append() {} }, { createElement() {} }, {});
await controller.loadAccdbFile({
  name: 'SYS-RDG-006-2.accdb',
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});
assert.equal(controller.error ?? '', '', `The model must load: ${controller.error}`);
controller.setBourdonMode('NONE'); // as CAESAR ran it (lfea-accdb-sys-rdg-006-check.mjs)
controller.setRequestedCaseIds(CASES);
assert.equal(controller.error ?? '', '', controller.error);
let preFlight = controller.getPreFlight();
assert.notEqual(preFlight.status, 'BLOCK');
if (!preFlight.solveAuthorized) {
  preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Local occasional comparison with CAESAR.',
  });
}
// Friction on, the app's default: the twin and the seismic cases solve without it by LFEA's own rule.
const executionAuthority = createLfeaNativeExecutionAuthority();
const state = executionAuthority.run(preFlight, { requestedCaseIds: CASES });
assert.equal(state.currentness, 'CURRENT', `All cases must solve: ${state.error ?? state.reason ?? ''}`);
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, state);
const solvedAt = Date.now();

// --- Element end increments ---------------------------------------------------
const output = await readAccdbNamedTables(new Uint8Array(bytes), ['OUTPUT_GLOBAL_ELEMENT_FORCES'], []);
const ciiRows = output.OUTPUT_GLOBAL_ELEMENT_FORCES.rows;
const ciiByCase = (label) => new Map(ciiRows.filter((row) => String(row.CASE).startsWith(label))
  .map((row) => [`${Math.round(row.FROM_NODE)}-${Math.round(row.TO_NODE)}`, row]));
const nodeLabel = (id) => String(id).replace(/^\D+/u, '');
const bindings = preFlight.preparation.structuralPreparation.segmentBindings;
const elementOf = new Map(bindings.map((row) => [`${nodeLabel(row.startNodeId)}-${nodeLabel(row.endNodeId)}`, row.elementId]));
const recoveries = new Map(resultsState.results.caseRecoveries.map((row) => [row.caseId, new Map(row.recovery.elementActions.map((a) => [a.elementId, a]))]));
const size = (x, y, z) => Math.hypot(x, y, z);
const ciiEnd = (row, end) => ({
  f: [row[`FX${end}`], row[`FY${end}`], row[`FZ${end}`]], m: [row[`MX${end}`], row[`MY${end}`], row[`MZ${end}`]],
});
const lfeaEnd = (action, end) => ({
  f: ['fx', 'fy', 'fz'].map((k) => action.global[end][k]), m: ['mx', 'my', 'mz'].map((k) => action.global[end][k]),
});
const minus = (a, b) => ({ f: a.f.map((v, i) => v - b.f[i]), m: a.m.map((v, i) => v - b.m[i]) });

const ciiTwin = ciiByCase(CII_TWIN);
const lfeaTwin = recoveries.get(TWIN);
const report = [];
for (const pair of SEISMIC) {
  const cii = ciiByCase(pair.cii);
  const lfea = recoveries.get(pair.caseId);
  const rows = [];
  for (const [key, row] of cii) {
    const elementId = elementOf.get(key);
    const base = ciiTwin.get(key);
    if (!elementId || !base || !lfea.has(elementId)) continue;
    for (const [ciiEndKey, lfeaEndKey] of [['F', 'I'], ['T', 'J']]) {
      const c = minus(ciiEnd(row, ciiEndKey), ciiEnd(base, ciiEndKey));
      const l = minus(lfeaEnd(lfea.get(elementId), lfeaEndKey), lfeaEnd(lfeaTwin.get(elementId), lfeaEndKey));
      rows.push({ key, end: lfeaEndKey, ciiM: size(...c.m), lfeaM: size(...l.m), ciiF: size(...c.f), lfeaF: size(...l.f) });
    }
  }
  assert.ok(rows.length > 100, `${pair.caseId}: element ends matched (${rows.length}).`);
  const floorM = 0.01 * Math.max(...rows.map((r) => r.ciiM));
  const floorF = 0.01 * Math.max(...rows.map((r) => r.ciiF));
  const inside = (ours, theirs, floor) => Math.abs(ours - theirs) <= Math.max(0.05 * Math.abs(theirs), floor);
  const momentsInside = rows.filter((r) => inside(r.lfeaM, r.ciiM, floorM)).length;
  const forcesInside = rows.filter((r) => inside(r.lfeaF, r.ciiF, floorF)).length;
  const ratios = rows.filter((r) => r.ciiM > floorM).map((r) => r.lfeaM / r.ciiM).sort((a, b) => a - b);
  const worst = rows.reduce((w, r) => (Math.abs(r.lfeaM - r.ciiM) > Math.abs(w.lfeaM - w.ciiM) ? r : w), rows[0]);
  report.push({
    caseId: pair.caseId, cii: `${pair.cii.replace(' (OPE)', '')} - CASE 10`, ends: rows.length, momentsInside, forcesInside,
    medianMomentRatio: Number(ratios[Math.floor(ratios.length / 2)].toFixed(4)),
    worstMoment: { element: worst.key, end: worst.end, lfeaNm: Math.round(worst.lfeaM), caesarNm: Math.round(worst.ciiM) },
  });
}
for (const row of report) {
  console.log(`${row.caseId} vs ${row.cii}: |dM| ${row.momentsInside}/${row.ends}, |dF| ${row.forcesInside}/${row.ends} element ends inside; `
    + `median |dM| ratio ${row.medianMomentRatio}; largest |dM| difference at ${row.worstMoment.element} ${row.worstMoment.end}: `
    + `${row.worstMoment.lfeaNm} vs ${row.worstMoment.caesarNm} N·m`);
  const mark = PASS_MARKS[row.caseId];
  if (mark) {
    assert.ok(row.momentsInside >= mark.momentsInside, `${row.caseId}: ${row.momentsInside} moments inside, mark ${mark.momentsInside}.`);
    assert.ok(row.forcesInside >= mark.forcesInside, `${row.caseId}: ${row.forcesInside} forces inside, mark ${mark.forcesInside}.`);
  }
}

// --- The app's own code check, with the occasional checks -------------------
const b31 = createLfeaNativeB31PublicationAuthority();
const status = runLfeaPracticalB31Check({
  sourceController: { getPreFlight: () => preFlight },
  executionAuthority,
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => b31.publish(preFlight, state, resultsState),
}, { scMpa: 137.9, shMpa: 137.9 });
const occasionalCount = Number(status.match(/occasional check: (\d+) check/u)?.[1]);
assert.ok(occasionalCount > 0, status);
const card = buildLfeaB31CodeSummary(b31.getState(), preFlight).categories.find((row) => row.category === 'OCCASIONAL');
console.log(`Code check: ${occasionalCount} occasional checks; governing ${card.governing.kind} ${card.governing.node} `
  + `${card.governing.ratio.toFixed(3)} (${card.governing.stressMpa.toFixed(1)} of ${card.governing.allowableMpa.toFixed(1)} MPa, ${card.governing.caseLabel}); ${card.overCount} over`);
console.log(JSON.stringify({
  check: 'lfea-b31-occasional-caesar-comparison', status: 'PASS',
  solveSeconds: Math.round((solvedAt - started) / 1000), seconds: Math.round((Date.now() - started) / 1000),
  cases: report, occasionalChecks: occasionalCount, governingRatio: Number(card.governing.ratio.toFixed(4)),
}));
