#!/usr/bin/env node
/**
 * Code checks tab summary (src/lfea/native-b31-summary.js): a display
 * projection of the published B31 application. It must keep every published
 * check, rank them by the sealed utilization, take the verdict from
 * utilization > 1, convert Pa to MPa without recalculating anything, and
 * name the CAESAR node at each element end. The Run button must leave the
 * user on Code checks, where the summary is.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { LFEA_B31_SUMMARY_TOP_COUNT, buildLfeaB31CodeSummary } from '../src/lfea/native-b31-summary.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-run.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

const path = 'benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml';
let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
  { fileName: path, content: readFileSync(path, 'utf8') },
));
if (!preFlight.solveAuthorized) {
  preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'Code summary check.',
  });
}
const executionAuthority = createLfeaNativeExecutionAuthority();
const executionState = executionAuthority.run(preFlight);
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
const b31 = createLfeaNativeB31PublicationAuthority();
const activated = [];
const runtime = {
  sourceController: { getPreFlight: () => preFlight },
  executionAuthority,
  layout: { activate: (viewId) => { activated.push(viewId); } },
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => { activated.push('results'); return b31.publish(preFlight, executionState, resultsState); },
};

assert.equal(buildLfeaB31CodeSummary(b31.getState(), preFlight), null, 'no summary before a check is published');

runLfeaPracticalB31Check(runtime, { scMpa: 137.9, shMpa: 130 });
assert.equal(activated.at(-1), 'code', 'the Run button leaves the user on Code checks');
console.log('LFEA-B31-SUMMARY-01 PASS the code-check Run returns to Code checks after publishing');

const state = b31.getState();
const published = state.application.results;
const summary = buildLfeaB31CodeSummary(state, preFlight);
assert.equal(summary.checkCount, published.length, 'every published check is summarised');
assert.equal(summary.rows.length, published.length);
assert.deepEqual(new Set(summary.rows.map((row) => row.checkId)), new Set(published.map((row) => row.checkId)));
for (let index = 1; index < summary.rows.length; index += 1) {
  assert.ok(summary.rows[index - 1].ratio >= summary.rows[index].ratio, 'highest ratio first');
}
assert.equal(summary.top.length, Math.min(LFEA_B31_SUMMARY_TOP_COUNT, published.length));
assert.equal(summary.maxRatio, Math.max(...published.map((row) => row.codeResult.utilization)));
const byId = new Map(published.map((row) => [row.checkId, row.codeResult]));
for (const row of summary.rows) {
  const result = byId.get(row.checkId);
  assert.equal(row.ratio, result.utilization, 'ratio is the published utilization');
  assert.equal(row.stressMpa, result.calculatedStress / 1e6);
  assert.equal(row.allowableMpa, result.allowableStress / 1e6);
}
console.log(`LFEA-B31-SUMMARY-02 PASS ${summary.checkCount} published checks ranked by sealed utilization, Pa shown as MPa`);

assert.equal(summary.pass, published.every((row) => row.codeResult.utilization <= 1));
assert.equal(summary.overCount, published.filter((row) => row.codeResult.utilization > 1).length);
for (const category of summary.categories) {
  const inCategory = published.filter((row) => row.codeResult.category === category.category);
  assert.equal(category.checkCount, inCategory.length);
  assert.equal(category.governing.ratio, Math.max(...inCategory.map((row) => row.codeResult.utilization)));
}
assert.equal(summary.categories[0].category, 'SUSTAINED', 'sustained is listed first');
console.log(`LFEA-B31-SUMMARY-03 PASS verdict ${summary.pass ? 'PASS' : 'FAIL'}, highest ratio ${summary.maxRatio.toFixed(3)}, governing row per category`);

for (const row of summary.rows) {
  assert.ok(row.node && (/^\d+$/u.test(row.node) || /^within \d+–\d+$/u.test(row.node)),
    `${row.checkId} names a CAESAR node, or the bend it lies inside (got ${row.node})`);
}
assert.ok(summary.rows.some((row) => row.kind === 'Bend'), 'bend ends are labelled');
console.log('LFEA-B31-SUMMARY-04 PASS every check is located at a CAESAR node or inside a named bend');

runLfeaPracticalB31Check(runtime, { scMpa: 10, shMpa: 10 });
const low = buildLfeaB31CodeSummary(b31.getState(), preFlight);
const lowResults = b31.getState().application.results;
assert.equal(low.pass, false, 'low allowables fail');
assert.equal(low.overCount, lowResults.filter((row) => row.codeResult.utilization > 1).length);
assert.ok(low.overCount > 0 && low.rows.filter((row) => row.over).every((row) => row.ratio > 1));
console.log(`LFEA-B31-SUMMARY-05 PASS low allowables: FAIL with ${low.overCount} of ${low.checkCount} over`);
