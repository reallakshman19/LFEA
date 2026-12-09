#!/usr/bin/env node
/**
 * InputXML reducers, inferred from a size change or declared
 * (src/core/geometry/adapters/inputxml-reducers.js).
 *
 * CAESAR's InputXML export can drop the reducer record and keep only the size
 * change. BM4 has four such elements and BM1 one. Before 2026-12-03 LFEA solved
 * and checked them as plain pipe at their own size. This check holds:
 *
 * 1. The rule finds CAESAR's reducers and nothing else. In BM4 it finds
 *    exactly the four elements that BM4_L.ACCDB (the same model, as a CAESAR
 *    database) carries INPUT_REDUCERS records for, with CAESAR's outlet OD.
 *    The outlet wall also matches, except at 20220-20230: CAESAR's record
 *    says 12.7 mm there, the bend after it 15.09 mm, and the InputXML carries
 *    only the bend's. In BM1 it finds 20-30, where CAESAR's own hoop stress
 *    differs from end to end.
 * 2. Each inferred reducer is one CONDITIONAL pre-flight finding, is solved
 *    as ten cylinders, and is checked with B31J reducer factors.
 * 3. A declared <REDUCER> gives the same solve input and B31 factors as the
 *    inferred one. Before this change a declared InputXML reducer was
 *    labelled ten-cylinder but solved as a uniform stick.
 * 4. The rule's edges: an element longer than twice the larger OD stays
 *    plain pipe, named in one ADVISORY finding.
 * 5. BM4 sustained (W+P1) against CAESAR CASE 19, which is friction-free like
 *    LFEA: 7 of the 8 reducer ends within 1% (before: -12% to +18%).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseInputXmlModelHealthSource } from '../src/core/geometry/adapters/inputxml-model-health-source.js';
import { INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT } from '../src/core/geometry/adapters/inputxml-reducers.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { lfeaB31EndFittings } from '../src/lfea/practical-b31-fittings.js';
import { hasPlainLanguage } from '../src/workspace/lfea-finding-plain-language.js';
import { lfeaFindingSuggestedAction } from '../src/workspace/lfea-finding-suggested-action.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createCaesarEndKey } from './lfea-caesar-end-key.mjs';

const BM4 = 'benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml';
const BM4_OUTPUT = 'benchmarks/LFEA/BM4/Output_BM4.xml';
const BM4L = 'benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB';
const BM1 = 'benchmarks/LFEA/BM1/BM1_InputXML.xml';
const BM1_OUTPUT = 'benchmarks/LFEA/BM1/BM1_CIIOutput.xml';
const bm4Xml = readFileSync(BM4, 'utf8');
const rel = (a, b) => Math.abs(a / b - 1);
const inferredOf = (source) => source.diagnostics.find((row) => row.code === 'INPUTXML_REDUCER_INFERRED_FROM_SIZE_CHANGE') ?? null;
const skippedOf = (source) => source.diagnostics.find((row) => row.code === 'INPUTXML_SIZE_CHANGE_NOT_INFERRED') ?? null;
const pairs = (rows) => rows.map((row) => `${row.fromNodeId}-${row.nodeId}`).sort();

// --- 1. The rule finds CAESAR's reducers ---------------------------------
const bm4 = parseInputXmlModelHealthSource(bm4Xml, { fileName: BM4 });
const bm4Inferred = inferredOf(bm4);
assert.ok(bm4Inferred, 'BM4: reducers inferred');
assert.deepEqual(pairs(bm4Inferred.data.reducers), ['20220-20230', '20280-20290', '22000-22010', '22100-22110']);
assert.equal(skippedOf(bm4), null, 'BM4: every size change at an in-line node is one of its reducers');
assert.equal(bm4Inferred.severity, 'warn');
assert.equal(bm4Inferred.disposition, 'CONDITIONAL', 'An inferred reducer is accepted before the run, like any simplification');
assert.equal(bm4Inferred.data.labelledDefault, INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT);
assert.match(bm4Inferred.data.review, /^NOT ENGINEER-REVIEWED/u);
for (const row of bm4Inferred.data.reducers) {
  const record = bm4.elementRecords.find((element) => element.sourceFeatureId === row.sourceFeatureId);
  const child = record.childFeatures.find((feature) => feature.kind === 'REDUCER');
  assert.equal(child?.inferred, true, `${row.sourceFeatureId}: the inferred reducer is on its source record, marked inferred`);
  assert.equal(Number(child.rawAttributes.DIAMETER2), row.toOuterDiameter);
}

if (existsSync(BM4L)) {
  const MDBReaderModule = await import('mdb-reader');
  const MDBReader = MDBReaderModule.default ?? MDBReaderModule;
  const reader = new MDBReader(readFileSync(BM4L));
  const records = new Map(reader.getTable('INPUT_REDUCERS').getData().map((row) => [Number(row.RED_PTR), row]));
  const caesar = reader.getTable('INPUT_BASIC_ELEMENT_DATA').getData()
    .filter((row) => Number(row.REDUCER_PTR) > 0)
    .map((row) => ({ key: `${Math.round(row.FROM_NODE)}-${Math.round(row.TO_NODE)}`, ...records.get(Number(row.REDUCER_PTR)) }));
  assert.deepEqual(caesar.map((row) => row.key).sort(), pairs(bm4Inferred.data.reducers),
    'BM4: the inferred reducers are exactly the elements CAESAR has reducer records for (BM4_L.ACCDB)');
  const wallMismatches = [];
  for (const row of caesar) {
    const inferred = bm4Inferred.data.reducers.find((entry) => `${entry.fromNodeId}-${entry.nodeId}` === row.key);
    assert.ok(rel(inferred.toOuterDiameter, row.DIAMETER2) < 1e-3, `${row.key}: outlet OD ${inferred.toOuterDiameter} vs CAESAR ${row.DIAMETER2}`);
    if (row.THICKNESS2 > 0 && rel(inferred.toWallThickness, row.THICKNESS2) > 1e-3) wallMismatches.push(`${row.key} ${inferred.toWallThickness} vs ${row.THICKNESS2}`);
  }
  assert.deepEqual(wallMismatches, ['20220-20230 15.0876 vs 12.699999809265137'],
    'BM4: the outlet wall is CAESAR\'s everywhere but 20220-20230, whose reducer wall the InputXML does not carry');
} else {
  console.log(JSON.stringify({ part: 'BM4_L reducer records', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: BM4L }));
}

const bm1 = parseInputXmlModelHealthSource(readFileSync(BM1, 'utf8'), { fileName: BM1 });
assert.deepEqual(pairs(inferredOf(bm1).data.reducers), ['20-30'], 'BM1: element 20-30 (273.05 to 323.85 mm) is its one reducer');
assert.equal(skippedOf(bm1), null);
// CAESAR solved 20-30 with a varying section: its hoop stress differs from end to end.
const bm1Out = readFileSync(BM1_OUTPUT, 'utf8');
const hoop = bm1Out.match(/FROM_NODE="20" TO_NODE="30"[^>]*>\s*<AXIAL_STRESS[^>]*>\s*<BENDING_STRESS[^>]*>\s*<TORSION_STRESS[^>]*>\s*<HOOP_STRESS FROM="([-\d.]+)" TO="([-\d.]+)"/u);
assert.ok(hoop && Number(hoop[2]) / Number(hoop[1]) > 1.1, 'BM1: CAESAR\'s hoop stress on 20-30 rises toward the 323.85 mm end');

// --- 4. The rule's edges ---------------------------------------------------
/** Rewrite one element's start tag, or put a child record inside it. */
function editElement(xml, from, to, edit) {
  const start = xml.indexOf(`<PIPINGELEMENT FROM_NODE="${from}.000000" TO_NODE="${to}.000000"`);
  assert.ok(start >= 0, `element ${from}-${to} in BM4`);
  const end = xml.indexOf('>', start) + 1;
  return xml.slice(0, start) + edit(xml.slice(start, end)) + xml.slice(end);
}
const withChild = (child) => (tag) => (tag.endsWith('/>') ? `${tag.slice(0, -2)}>${child}</PIPINGELEMENT>` : `${tag}${child}`);

const longXml = editElement(bm4Xml, 22000, 22010, (tag) => tag.replace('DELTA_Z="-140.000000"', 'DELTA_Z="-400.000000"'));
const long = parseInputXmlModelHealthSource(longXml, { fileName: 'BM4-long-reducer.xml' });
assert.deepEqual(pairs(inferredOf(long).data.reducers), ['20220-20230', '20280-20290', '22100-22110']);
assert.equal(skippedOf(long)?.disposition, 'ADVISORY', 'A size change the rule does not take is named, not blocking');
assert.deepEqual(skippedOf(long).data.nodes.map((row) => [row.nodeId, row.reason]),
  [['22010', 'element ending there is longer than twice the larger OD']]);

// --- 3. Declared equals inferred --------------------------------------------
// Declared records with the inferred outlet sizes. THICKNESS2 0 means "the
// joining element's wall", which at 22110 is a flange's declared wall (a
// rigid's analysis section is the rigid's, so only the declared size counts).
let declaredXml = bm4Xml;
for (const row of bm4Inferred.data.reducers) {
  const thickness = row.nodeId === '22110' ? 0 : row.toWallThickness;
  declaredXml = editElement(declaredXml, row.fromNodeId, row.nodeId,
    withChild(`<REDUCER DIAMETER2="${row.toOuterDiameter}" THICKNESS2="${thickness}" ALPHA="0" R1="0" R2="0"/>`));
}
const declared = parseInputXmlModelHealthSource(declaredXml, { fileName: 'BM4-declared-reducers.xml' });
assert.equal(inferredOf(declared), null, 'Declared reducers are not inferred again');
assert.equal(skippedOf(declared), null);

function preFlightOf(fileName, content) {
  return prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ['IXP-W', 'IXP-WP'] }));
}
function reducerInputs(preFlight) {
  const meta = new Map((preFlight.preparation.sourcePreparation.normalizedGeometry.segments ?? []).map((row) => [String(row.id), row.meta ?? {}]));
  const fittings = lfeaB31EndFittings(preFlight).fittings;
  return preFlight.preparation.structuralPreparation.segmentBindings
    .filter((binding) => binding.componentKind === 'REDUCER')
    .map((binding) => {
      const { toOuterDiameter, toWallThickness } = meta.get(String(binding.segmentId)).reducer;
      const ends = ['I', 'J'].map((end) => fittings.get(`${binding.elementId}:${end}`));
      return {
        elementId: binding.elementId, limitation: binding.limitationCode, toOuterDiameter, toWallThickness,
        indices: ends.map((fitting) => fitting.stressFactorSet.sustainedIndices.inPlaneBending.value),
        endSections: ends.map((fitting) => fitting.endSection),
        notes: ends.map((fitting) => fitting.note),
      };
    });
}
const inferredPreFlight = preFlightOf(BM4, bm4Xml);
const inferredInputs = reducerInputs(inferredPreFlight);
const declaredInputs = reducerInputs(preFlightOf('BM4-declared-reducers.xml', declaredXml));
assert.equal(inferredInputs.length, 4);
for (const row of inferredInputs) {
  assert.equal(row.limitation, 'UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT', `${row.elementId} is solved as ten cylinders`);
  assert.ok(row.notes.every((note) => note.startsWith('inferred reducer ')), `${row.elementId}: the B31 note says the reducer is inferred`);
  assert.equal(row.endSections[0], null);
  assert.ok(row.endSections[1].outerDiameter === row.toOuterDiameter, `${row.elementId}: the outlet end is checked at the outlet size`);
}
const strip = (rows) => rows.map(({ notes, ...row }) => ({ ...row, notes: notes.map((note) => note.replace(/^inferred /u, '')) }));
assert.deepEqual(strip(declaredInputs), strip(inferredInputs),
  'A declared reducer gives the same solve input and B31 factors as the inferred one');
assert.ok(declaredInputs.every((row) => row.notes.every((note) => note.startsWith('reducer '))));

// --- 2. Pre-flight ------------------------------------------------------------
const finding = inferredPreFlight.preparation.findings.find((row) => row.code === 'INPUTXML_REDUCER_INFERRED_FROM_SIZE_CHANGE');
assert.equal(finding?.severity, 'WARNING');
assert.equal(finding.disposition, 'CONDITIONAL');
assert.equal(finding.authorizationRequired, true);
for (const code of ['INPUTXML_REDUCER_INFERRED_FROM_SIZE_CHANGE', 'INPUTXML_SIZE_CHANGE_NOT_INFERRED']) {
  assert.ok(hasPlainLanguage(code), `${code} plain language`);
  assert.ok(lfeaFindingSuggestedAction(code), `${code} suggested action`);
}

// --- 5. BM4 sustained vs CAESAR CASE 19 (friction-free) ----------------------
const preFlight = authorizeLinearPipingInputXmlPreFlight(inferredPreFlight, {
  approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'InputXML reducer inference check.',
});
// CASE 19 is friction-free, so LFEA's support friction is switched off (lfea-support-friction-setting.js).
const executionAuthority = createLfeaNativeExecutionAuthority({ supportFriction: false });
const executionState = executionAuthority.run(preFlight);
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
const b31 = createLfeaNativeB31PublicationAuthority();
runLfeaPracticalB31Check({
  preFlight, b31, executionAuthority,
  sourceController: { getPreFlight: () => preFlight },
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => b31.publish(preFlight, executionState, resultsState),
}, { scMpa: 137.9, shMpa: 137.9 });

const output = readFileSync(BM4_OUTPUT, 'utf8');
const sus = output.slice(output.indexOf('LOADCASE="CASE 19 (SUS)'), output.indexOf('LOADCASE="CASE 20'));
const caesar = new Map();
// The stress block's AXIAL_STRESS is SLP + Fa / A, Fa the member force (tension +).
for (const m of sus.matchAll(/FROM_NODE="(\d+)" TO_NODE="(\d+)"[^>]*>\s*<AXIAL_STRESS FROM="([-\d.]+)" TO="([-\d.]+)"\/>\s*<BENDING_STRESS[^>]*>\s*<TORSION_STRESS[^>]*>\s*<HOOP_STRESS[^>]*>\s*<MAX_STRESS_INTENSITY[^>]*>\s*<CODE_STRESS FROM="([-\d.]+)" TO="([-\d.]+)"/gu)) {
  caesar.set(`${m[1]}-${m[2]}`, { stressI: +m[3] / 1e3, stressJ: +m[4] / 1e3, codeI: +m[5] / 1e3, codeJ: +m[6] / 1e3 });
}
for (const m of sus.matchAll(/FROM_NODE="(\d+)" TO_NODE="(\d+)"[^>]*>\s*<AXIAL_STRESS[^>]*>\s*<SLP FROM="([-\d.]+)" TO="([-\d.]+)"/gu)) {
  const row = caesar.get(`${m[1]}-${m[2]}`);
  const [slpI, slpJ] = [+m[3] / 1e3, +m[4] / 1e3];
  caesar.set(`${m[1]}-${m[2]}`, { ...row, slpI, slpJ, axialI: row?.stressI - slpI, axialJ: row?.stressJ - slpJ });
}
const structural = preFlight.preparation.structuralPreparation;
const endKey = createCaesarEndKey(preFlight, new Set(caesar.keys()));
const rows = b31.getState().application.results
  .filter((row) => /-IXP-WP$/u.test(row.checkId) && row.codeResult.stressTerms.pressure > 0)
  .map((row) => {
    const [, elementId, end] = row.checkId.match(/^B31-SUS-(.+)-([IJ])-IXP-WP$/u);
    const binding = structural.segmentBindings.find((entry) => entry.elementId === elementId);
    const mapped = endKey(binding, end);
    const reference = mapped ? caesar.get(mapped.key) : undefined;
    return {
      key: `${binding.startNodeId}-${binding.endNodeId} ${end}`, kind: binding.componentKind,
      lfea: row.codeResult.calculatedStress / 1e6, sp: row.codeResult.stressTerms.pressure / 1e6,
      caesar: reference?.[`code${mapped?.end}`], slp: reference?.[`slp${mapped?.end}`],
      axial: row.codeResult.stressTerms.axial / 1e6, caesarAxial: reference?.[`axial${mapped?.end}`],
    };
  })
  .filter((row) => row.caesar > 0 && row.slp > 0);
const measure = (list) => ({
  checks: list.length,
  slp: list.filter((row) => rel(row.sp, row.slp) <= 1e-3).length,
  within1Pct: list.filter((row) => rel(row.lfea, row.caesar) <= 0.01).length,
  within5Pct: list.filter((row) => rel(row.lfea, row.caesar) <= 0.05).length,
  maxPct: +(Math.max(...list.map((row) => rel(row.lfea, row.caesar))) * 100).toFixed(1),
});
const reducers = rows.filter((row) => row.kind === 'REDUCER');
const summary = {
  reducers: measure(reducers),
  others: measure(rows.filter((row) => row.kind !== 'BEND')),
  bends: measure(rows.filter((row) => row.kind === 'BEND')),
};
console.log(JSON.stringify({ check: 'BM4 sustained vs CAESAR CASE 19 (friction-free)', ...summary }));
// Measured 2026-12-03. Before inference the 8 reducer ends were checked as
// plain pipe at -19.7% to +17.6%, with the pressure term wrong at 4 of them.
assert.equal(summary.reducers.checks, 8);
// The axial term (Fa / A, tension +) is CAESAR's at every end: since 2026-12-09
// an I end's sign is the member's (codePointSectionAction). Before, every I end
// carried minus the member force, so a compression added to the pressure stress.
const axialRows = rows.filter((row) => Number.isFinite(row.caesarAxial));
assert.equal(axialRows.length, rows.length, 'CAESAR axial stress read at every compared end');
assert.ok(Math.max(...axialRows.map((row) => Math.abs(row.axial - row.caesarAxial))) <= 0.06,
  "BM4: every end's axial stress within 0.06 MPa of CAESAR's");
assert.ok(reducers.filter((row) => row.key !== '20220-20230 J').every((row) => Math.abs(row.axial - row.caesarAxial) <= 1e-3),
  "BM4: every reducer end's axial stress is CAESAR's, besides the one on another wall");
// 22100-22110 I went 0.28% -> 1.16% low with that sign: its axial term is now
// CAESAR's (-0.176 MPa, a compression, where it had +0.176), which uncovers
// its bending part 4.7% under CAESAR's (9.49 against 9.96 MPa), the reducer
// SIF gap recorded in docs/PRACTICAL_ANALYSIS_POLICY.md.
assert.deepEqual(reducers.filter((row) => rel(row.lfea, row.caesar) > 0.01).map((row) => row.key), ['20220-20230 J', '22100-22110 I'],
  'Every BM4 reducer end is within 1% of CAESAR, except the one whose reducer wall the InputXML does not carry and 22100-22110 I');
assert.ok(rel(reducers.find((row) => row.key === '22100-22110 I').lfea, 40.258) <= 0.012, '22100-22110 I within 1.2% of CAESAR');
const odd = reducers.find((row) => row.key === '20220-20230 J');
assert.ok(rel(odd.slp, 45.76) < 1e-3 && rel(odd.sp, 36.6) < 2e-3,
  '20220-20230 J: CAESAR\'s pressure term is for its 12.7 mm reducer wall, LFEA\'s for the 15.09 mm bend after it');
// Whole model, friction-free (before: others 124 / 115 / 123 / 19.7%; bends unchanged).
// 2026-12-09, the tee-classified bend 20690-20700 an arc (it was a chord): others within 1% 121 -> 122;
// bends 44 -> 50 ends, within 1% 41 -> 48, all within 5%, worst 1.7%.
// Then the axial sign at I ends: others within 1% 122 -> 124; bends 48 -> 49, worst 1.7% -> 1.0%.
assert.ok(summary.others.checks === 128 && summary.others.slp >= 127 && summary.others.within1Pct >= 124
  && summary.others.within5Pct >= 127 && summary.others.maxPct <= 19.8, 'BM4 sustained vs CASE 19');
assert.ok(summary.bends.checks === 50 && summary.bends.within1Pct >= 49 && summary.bends.within5Pct === 50
  && summary.bends.maxPct <= 1.0, 'BM4 bends vs CASE 19');
console.log('LFEA InputXML reducer inference check PASS');
