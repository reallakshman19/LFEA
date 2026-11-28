#!/usr/bin/env node
/**
 * Results tab pickers (src/lfea/native-results-report.js): one load case and
 * one report at a time. Node labels must read as CAESAR nodes, bend interior
 * points must be named by their bend, and the report must stay a display of
 * the raw and recovered values (unit conversion only).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LFEA_RESULTS_REPORTS, lfeaNodeLabeler, nodeLabel } from '../src/lfea/native-results-report.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import { prepareLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';

assert.deepEqual(LFEA_RESULTS_REPORTS.map((row) => row.reportId),
  ['DISPLACEMENTS', 'RESTRAINT_LOADS', 'ELEMENT_FORCES', 'SUPPORT_ACTIONS']);
assert.equal(nodeLabel('IXP.N20010'), '20010');
console.log('LFEA-RESULTS-REPORT-01 PASS four reports; raw node IXP.N20010 reads as CAESAR node 20010');

const path = 'benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml';
const preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
  { fileName: path, content: readFileSync(path, 'utf8') },
));
const bindings = preFlight.preparation.structuralPreparation.segmentBindings;
const label = lfeaNodeLabeler(preFlight);
const ids = [...new Set(bindings.flatMap((row) => [String(row.startNodeId), String(row.endNodeId)]))];
const inner = ids.filter((id) => !/^\d+$/u.test(id));
assert.ok(inner.length > 0, 'BM4 has bend interior points');
for (const id of ids) {
  const text = label(id);
  if (/^\d+$/u.test(id)) assert.equal(text, id);
  else assert.match(text, /^bend \d+–\d+ · [A-Z]+\d+$/u, `${id} is named by its bend (got ${text})`);
  assert.equal(label(`IXP.N${id}`), text, 'raw solver node ids label the same way');
}
console.log(`LFEA-RESULTS-REPORT-02 PASS ${ids.length - inner.length} CAESAR nodes and ${inner.length} bend points labelled`);

const source = readFileSync('src/lfea/native-results-report.js', 'utf8');
assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML/u);
assert.doesNotMatch(source, /compileResultRecovery|linear-fea-b31-code-engine|linear-piping-support-action-triad/u);
// The only arithmetic on engineering values is the stated display conversion.
assert.match(source, /MM_PER_M = 1000/u);
assert.match(source, /DEG_PER_RAD = 180 \/ Math\.PI/u);
assert.doesNotMatch(source, /value\s*[+\-]\s*\w|values\[dof\]\s*[+\-]/u);
console.log('LFEA-RESULTS-REPORT-03 PASS report is display-only: mm and deg conversion, no recomputation');
