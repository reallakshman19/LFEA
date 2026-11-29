#!/usr/bin/env node
/**
 * Alpha readiness: the app says it is an alpha and what it does not model,
 * the mock-data button stays out of production builds, a reload warns before
 * it drops the model and its runs, and Source and Review state one tally of
 * the same pre-flight findings.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LFEA_ALPHA_LIMITATIONS, LFEA_ISSUES_URL, installLfeaUnloadGuard, lfeaHasUnsavedWork,
} from '../src/lfea/alpha-notice.js';
import { buildLfeaErrorCheckPresentation } from '../src/workspace/lfea-diagnostics/lfea-error-check-presentation.js';
import { lfeaFindingTally, lfeaFindingTallyText } from '../src/workspace/lfea-finding-tally.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import { prepareLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
assert.match(version, /^\d+\.\d+\.\d+-alpha\.\d+$/u, 'package version is an alpha pre-release');
assert.match(readFileSync('vite.config.js', 'utf8'), /__APP_VERSION__: JSON\.stringify\(appVersion\)/u);
assert.match(readFileSync('src/lfea/bootstrap.js', 'utf8'), /__APP_VERSION__/u);
assert.ok(LFEA_ALPHA_LIMITATIONS.length >= 5);
assert.ok(LFEA_ALPHA_LIMITATIONS.some((line) => /friction/u.test(line)));
assert.ok(LFEA_ALPHA_LIMITATIONS.some((line) => /Runs are saved in this browser .* The imported model itself is not saved/u.test(line)));
assert.equal(LFEA_ISSUES_URL, 'https://github.com/reallakshman19/LFEA/issues/new');
console.log(`LFEA-ALPHA-01 PASS v${version}: alpha label, ${LFEA_ALPHA_LIMITATIONS.length} stated limitations, issue link`);

const main = readFileSync('src/lfea/main.js', 'utf8');
assert.match(main, /allowMockData: import\.meta\.env\.DEV/u, 'production builds turn mock data off');
assert.match(main, /mountLfeaAlphaNotice\(/u);
assert.match(main, /installLfeaUnloadGuard\(window, application\)/u);
assert.match(readFileSync('src/workspace/lfea-workbench-controller.js', 'utf8'),
  /onMock: this\.allowMockData \? \(\) => this\.loadMockData\(\) : null/u);
assert.match(readFileSync('src/workspace/lfea-workbench-panels.js', 'utf8'), /mock\.hidden = !handlers\.onMock/u);
console.log('LFEA-ALPHA-02 PASS the [SIMULATED] mock button is development-only');

const fakeApp = (runs, preFlight, saved = false) => ({
  getNativeRunHistory: () => ({ entries: Array.from({ length: runs }, () => ({ saved })) }),
  getInputXmlPreFlight: () => preFlight,
});
assert.equal(lfeaHasUnsavedWork(fakeApp(0, null)), false);
assert.equal(lfeaHasUnsavedWork(fakeApp(0, {})), true, 'the imported model is never saved');
assert.equal(lfeaHasUnsavedWork(fakeApp(2, null)), true, 'runs this browser did not save');
assert.equal(lfeaHasUnsavedWork(fakeApp(2, null, true)), false, 'saved runs come back after a reload');
assert.equal(lfeaHasUnsavedWork({ getNativeRunHistory: () => { throw new Error('destroyed'); } }), false);
const listeners = new Map();
const fakeWindow = {
  addEventListener: (type, fn) => listeners.set(type, fn),
  removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
};
let app = fakeApp(0, null);
const remove = installLfeaUnloadGuard(fakeWindow, { getNativeRunHistory: () => app.getNativeRunHistory(), getInputXmlPreFlight: () => app.getInputXmlPreFlight() });
const fire = () => {
  const event = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  listeners.get('beforeunload')(event);
  return event.prevented;
};
assert.equal(fire(), false, 'nothing to lose: no prompt');
app = fakeApp(1, {});
assert.equal(fire(), true, 'a run would be lost: prompt');
remove();
assert.equal(listeners.has('beforeunload'), false);
console.log('LFEA-ALPHA-03 PASS reload warns only when a model or run would be lost');

const path = 'benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml';
const preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
  { fileName: path, content: readFileSync(path, 'utf8') },
));
const sourceTally = lfeaFindingTally(preFlight.preparation.findings);
const reviewTally = lfeaFindingTally(buildLfeaErrorCheckPresentation(preFlight).rows);
assert.deepEqual(reviewTally, sourceTally, 'Source and Review count the same findings');
assert.ok(sourceTally.findings > 0 && sourceTally.passed > 0);
assert.equal(sourceTally.findings + sourceTally.passed, preFlight.preparation.findings.length);
const text = lfeaFindingTallyText(sourceTally);
assert.match(text, /^\d+ distinct issues? across \d+ findings?, (none|\d+) blocking; \d+ checks? passed$/u);
for (const file of ['src/workspace/linear-piping-inputxml-source-workflow.js', 'src/workspace/lfea-diagnostics/lfea-error-check-panel.js']) {
  assert.match(readFileSync(file, 'utf8'), /lfeaFindingTallyText\(/u, `${file} states the shared tally`);
}
console.log(`LFEA-ALPHA-04 PASS BM4 Source and Review agree: ${text}`);
