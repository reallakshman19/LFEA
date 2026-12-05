#!/usr/bin/env node
/**
 * ACCDB models other than BM4_L: what reads, what is disclosed, what stops.
 *
 * Before this, the ACCDB adapter read BM4_L-shaped models only. Other models
 * either stopped on a restraint code it had no evidence for (X, Z, -Y ...) or
 * a unit label it did not know ("lb./sq.in."), or -- worse -- ran with a
 * hanger, a specified displacement or a uniform load silently missing.
 *
 * Every case here is BM4_L itself, read from the committed file and edited in
 * memory into the shape another CAESAR model would have, so each assertion is
 * about one change on a real model:
 *
 *   1. Restraint types follow CAESAR's own RESTRAINT_TYPES table, which this
 *      check re-reads from BM4_L row for row; the compiled set is tied to
 *      what the restraint classifier actually accepts.
 *   2. Unread features raise one finding each, named, instead of vanishing.
 *   3. Unit labels CAESAR writes resolve; an unknown label falls back to the
 *      file's own conversion factor as a labelled default; a label and factor
 *      that disagree stop the model.
 *   4. Every new finding code has plain-language text and a suggested action.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import {
  LFEA_ACCDB_MODEL_TABLES, createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource,
} from '../src/workspace/lfea-accdb-source.js';
import { accdbTablesToCanonicalGeometry } from '../src/core/geometry/adapters/accdb-to-canonical-geometry.js';
import {
  ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_PROFILE,
  accdbRestraintTypeCorrespondence,
  accdbRestraintTypeSourceLabel,
} from '../src/core/geometry/adapters/accdb-restraint-type-correspondence.js';
import { CANONICAL_RESTRAINT_TYPE_CODES } from '../src/core/geometry/adapters/inputxml-restraint-type-mutation.js';
import { classifyRestraint, restraintDispositions } from '../src/core/linear-piping-analysis-consumer/inputxml-feature-inventory-restraints.js';
import { DISCLOSED_GENERIC_ANALYZER_APPROXIMATION_PROFILE as APPROXIMATE } from '../src/core/linear-piping-analysis-consumer/inputxml-model-health-profile.js';
import { resolveAccdbUnitScale } from '../src/core/geometry/adapters/accdb-unit-system.js';
import { parseAccdbModelHealthSource } from '../src/core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { hasPlainLanguage } from '../src/workspace/lfea-finding-plain-language.js';
import { lfeaFindingSuggestedAction } from '../src/workspace/lfea-finding-suggested-action.js';

const bytes = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const tables = await readAccdbNamedTables(bytes, [...LFEA_ACCDB_MODEL_TABLES, 'RESTRAINT_TYPES'], []);
const rows = (t, name) => t[name].rows;
const edited = (mutate) => {
  const copy = structuredClone(tables);
  mutate(copy);
  return copy;
};
const geometryOf = (t) => accdbTablesToCanonicalGeometry(t, { source: 'accdb-generality-check' });
const codesOf = (geometry, severity) => geometry.diagnostics.filter((d) => d.severity === severity).map((d) => d.code);
const findingCodes = new Set();
const expectFinding = (geometry, severity, code) => {
  const found = geometry.diagnostics.find((d) => d.code === code);
  assert.ok(found, `Expected ${code}; got ${JSON.stringify(geometry.diagnostics.map((d) => d.code))}`);
  assert.equal(found.severity, severity, `${code} severity`);
  findingCodes.add(code);
  return found;
};
const firstRestraint = (t, typeId) => rows(t, 'INPUT_RESTRAINTS').find((r) => Math.round(r.RES_TYPEID) === typeId);
const firstPipe = (t) => rows(t, 'INPUT_BASIC_ELEMENT_DATA').find((r) => !(r.BEND_PTR > 0) && !(r.RIGID_PTR > 0) && !(r.REDUCER_PTR > 0));

// --- Baseline: BM4_L reads as before, plus the one thing it never said ------
const baseline = geometryOf(tables);
assert.equal(baseline.valid, true, 'BM4_L must still read as valid geometry.');
assert.deepEqual(codesOf(baseline, 'error'), [], 'BM4_L must raise no errors.');
// BM4_L declares T2 = 85 C, T3 = 5 C and a hydrotest pressure. Their cases
// are built since step 4 of docs/NEXT-5-STEPS.md, so nothing is unread; a
// fourth temperature or a second pressure still is.
assert.ok(!baseline.diagnostics.some((d) => d.code === 'ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED'),
  'BM4_L: T2, T3 and the hydrotest are analysed, so no extra condition is reported.');
const t4 = geometryOf(edited((t) => { for (const r of rows(t, 'INPUT_BASIC_ELEMENT_DATA')) r.TEMP_EXP_C4 = 40; }));
const extra = expectFinding(t4, 'warn', 'ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED');
assert.deepEqual(extra.data.fields.map((f) => f.field), ['TEMP_EXP_C4']);
assert.equal(extra.data.labelledDefault, 'ACCDB_UNREAD_FEATURE_OMITTED_V1');
assert.match(extra.data.review, /^NOT ENGINEER-REVIEWED/u);

// --- 1. Restraint types ----------------------------------------------------
const profile = ACCDB_RESTRAINT_TYPE_CORRESPONDENCE_PROFILE;
assert.deepEqual(
  rows(tables, 'RESTRAINT_TYPES').map((r) => [Math.round(r.RES_TYPEID), String(r.RES_TYPE)]),
  profile.labels.map((label, index) => [index + 1, label]),
  "The hard-coded table must equal BM4_L's own RESTRAINT_TYPES, row for row.",
);
const compiledLabels = [];
for (let code = 1; code <= profile.labels.length; code += 1) {
  const label = accdbRestraintTypeSourceLabel(code);
  const row = accdbRestraintTypeCorrespondence(code);
  const canonical = CANONICAL_RESTRAINT_TYPE_CODES[label];
  // What the classifier does with this kind, on an axis-aligned direction.
  const compiled = canonical !== undefined && classifierCompiles(label);
  assert.equal(row !== null, compiled,
    `ACCDB ${code} (${label}): mapped=${row !== null} but the restraint classifier ${compiled ? 'compiles' : 'does not compile'} it.`);
  if (row) {
    compiledLabels.push(label);
    assert.equal(row.typeLabel, label);
    assert.equal(row.typeCode, String(canonical));
    assert.equal(row.canonicalLabel, label, `${label} must round-trip through the canonical label table.`);
    assert.ok(['ANCHOR', 'GUIDE'].includes(row.conditioningClass));
  }
}
assert.deepEqual(compiledLabels, ['ANC', 'X', 'Y', 'Z', 'GUI', 'LIM', '+X', '+Y', '+Z', '-X', '-Y', '-Z']);
// The swaps the numbering would cause, read through the table instead.
assert.equal(accdbRestraintTypeCorrespondence(8).typeCode, '9', 'ACCDB 8 is GUI, InputXML 9.');
assert.equal(accdbRestraintTypeCorrespondence(9).typeCode, '8', 'ACCDB 9 is LIM, InputXML 8.');
assert.equal(accdbRestraintTypeCorrespondence(4).typeCode, '5', 'ACCDB 4 is Z, InputXML 5.');

for (const [typeId, label, typeCode] of [[2, 'X', '2'], [4, 'Z', '5'], [13, '+X', '13'], [17, '-Y', '17']]) {
  const geometry = geometryOf(edited((t) => { firstRestraint(t, 3).RES_TYPEID = typeId; }));
  assert.deepEqual(codesOf(geometry, 'error'), [], `RES_TYPEID ${typeId} (${label}) must read without error.`);
  const restraint = geometry.nodes.flatMap((n) => n.meta.restraints ?? []).find((r) => r.resTypeId === typeId);
  assert.equal(restraint.typeLabel, label);
  assert.equal(restraint.typeCode, typeCode);
}
for (const [typeId, label] of [[10, 'XSNB'], [5, 'RX'], [55, 'YSPR']]) {
  const geometry = geometryOf(edited((t) => { firstRestraint(t, 3).RES_TYPEID = typeId; }));
  assert.equal(geometry.valid, false, `${label} must stop the model.`);
  assert.equal(expectFinding(geometry, 'error', 'ACCDB_RESTRAINT_TYPE_NOT_SUPPORTED').data.sourceLabel, label);
}
const outside = geometryOf(edited((t) => { firstRestraint(t, 3).RES_TYPEID = 99; }));
assert.equal(outside.valid, false);
assert.equal(expectFinding(outside, 'error', 'ACCDB_RESTRAINT_TYPE_UNMAPPED').data.resTypeId, 99);

// --- 2. Unread features ----------------------------------------------------
const pipeId = String(firstPipe(tables).ELEMENTID);
for (const [pointer, count, severity, code, disposition] of [
  ['HGR_PTR', 'NOHGRS', 'warn', 'ACCDB_HANGER_NOT_MODELED', 'CONDITIONAL'],
  ['EXPJ_PTR', 'NUMEXPJNT', 'error', 'ACCDB_EXPANSION_JOINT_NOT_SUPPORTED', undefined],
  ['DISP_PTR', 'NUMDISP', 'warn', 'ACCDB_DISPLACEMENT_NOT_APPLIED', 'CONDITIONAL'],
  ['ULOAD_PTR', 'NUMUNFLOAD', 'warn', 'ACCDB_UNIFORM_LOAD_NOT_APPLIED', 'CONDITIONAL'],
  ['WLOAD_PTR', 'NUMWIND', 'warn', 'ACCDB_WIND_LOAD_NOT_APPLIED', 'ADVISORY'],
  ['NOZ_PTR', 'NUMNOZ', 'warn', 'ACCDB_NOZZLE_FLEXIBILITY_NOT_MODELED', 'CONDITIONAL'],
  ['FLANGE_PTR', 'NUMFLANGE', 'warn', 'ACCDB_FLANGE_CHECK_NOT_PERFORMED', 'ADVISORY'],
]) {
  const geometry = geometryOf(edited((t) => {
    firstPipe(t)[pointer] = 1;
    rows(t, 'INPUT_CONTROL')[0][count] = 1;
  }));
  const found = expectFinding(geometry, severity, code);
  assert.deepEqual(found.data.sourceElementIds, [pipeId], `${code} names the element.`);
  assert.equal(found.disposition, disposition, `${code} disposition`);
  assert.equal(geometry.valid, severity !== 'error', `${code}: ${severity === 'error' ? 'stops' : 'does not stop'} the model.`);
  if (severity === 'warn') assert.equal(found.data.labelledDefault, 'ACCDB_UNREAD_FEATURE_OMITTED_V1');
}
const zUp = geometryOf(edited((t) => Object.assign(rows(t, 'INPUT_CONTROL')[0], { VERT_J: 0, VERT_K: 1 })));
assert.equal(zUp.valid, false, 'A Z-vertical model must stop: gravity here acts along -Y.');
assert.deepEqual(expectFinding(zUp, 'error', 'ACCDB_VERTICAL_AXIS_NOT_SUPPORTED').data.verticalAxis, { i: 0, j: 0, k: 1 });
const p2 = geometryOf(edited((t) => { for (const r of rows(t, 'INPUT_BASIC_ELEMENT_DATA')) r.PRESSURE2 = 5000; }));
assert.ok(expectFinding(p2, 'warn', 'ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED').data.fields.some((f) => f.field === 'PRESSURE2'));

// --- 3. Units ----------------------------------------------------------------
const units = rows(tables, 'INPUT_UNITS')[0];
const scale = (overrides, key) => resolveAccdbUnitScale({ ...units, ...overrides }, key);
for (const [label, key, factor] of [
  ['lb./sq.in.', 'stress', 6894.757293168], ['N./sq.mm.', 'stress', 1e6], ['kg./sq.cm.', 'stress', 98066.5],
  ['kg./cu.m.', 'pipeDensity', 1], ['kg.', 'force', 9.80665], ['kg.m.', 'moment', 9.80665],
]) {
  // The file's own factor for that unit, so the cross-check passes as it would in a real export.
  const english = { stress: 6894.757293168, pipeDensity: 27679.9047102, force: 4.4482216152605, moment: 0.1129848290276167 }[key];
  const field = { stress: ['STRESS', 'CSTRESS'], pipeDensity: ['PIPE_DENSITY', 'CPDENS'], force: ['FORCE', 'CFORCE'], moment: ['MOMENT_IN', 'CMOMENT_IN'] }[key];
  const resolved = scale({ [field[0]]: label, [field[1]]: english / factor }, key);
  assert.equal(resolved.basis, 'LABEL', `${label} reads by its label.`);
  assert.equal(resolved.factor, factor, `${label} = ${factor} SI.`);
  assert.equal(resolved.diagnostic, null);
}
const fromFile = scale({ STRESS: 'Kpascal' }, 'stress');
assert.equal(fromFile.basis, 'FILE_CONVERSION_FACTOR');
assert.ok(Math.abs(fromFile.factor / 1000 - 1) < 1e-5, `An unknown label falls back to the file factor (got ${fromFile.factor}).`);
assert.equal(fromFile.diagnostic.code, 'ACCDB_UNIT_FACTOR_FROM_FILE');
assert.equal(fromFile.diagnostic.data.labelledDefault, 'ACCDB_UNIT_FROM_FILE_CONVERSION_FACTOR_V1');
const disagree = scale({ STRESS: 'MPa' }, 'stress');
assert.equal(disagree.factor, null, 'A label that disagrees with its own factor converts nothing.');
assert.equal(disagree.diagnostic.code, 'ACCDB_UNIT_LABEL_FACTOR_DISAGREE');
assert.equal(scale({ STRESS: 'Kpascal', CSTRESS: null }, 'stress').diagnostic.code, 'ACCDB_UNIT_TOKEN_UNSUPPORTED',
  'No label and no factor: unconverted, as before.');

// Through the adapter: BM4_L restated in kgf/cm2 reads to the same model.
const KGF = 9.80665;
const kgf = edited((t) => {
  const row = rows(t, 'INPUT_UNITS')[0];
  Object.assign(row, { FORCE: 'kg.', MOMENT_IN: 'kg.m.', STRESS: 'kg./sq.cm.', PRESSURE: 'kg./sq.cm.', EMODULUS: 'kg./sq.cm.' });
  row.CFORCE = row.CFORCE / KGF;
  row.CMOMENT_IN = row.CMOMENT_IN / KGF;
  for (const name of ['CSTRESS', 'CPRESSURE', 'CEMOD']) row[name] = row[name] * 1000 / 98066.5;
  for (const r of rows(t, 'INPUT_BASIC_ELEMENT_DATA')) {
    for (const name of ['PRESSURE1', 'HYDRO_PRESSURE', 'MODULUS']) if (r[name] > 0) r[name] = r[name] * 1000 / 98066.5;
  }
  for (const r of rows(t, 'INPUT_RIGIDS')) if (r.RIGID_WGT > 0) r.RIGID_WGT /= KGF;
});
const kgfGeometry = geometryOf(kgf);
assert.deepEqual(codesOf(kgfGeometry, 'error'), []);
let worst = 0;
baseline.segments.forEach((segment, index) => {
  const other = kgfGeometry.segments[index];
  for (const name of ['pressure', 'hydroPressure', 'elasticModulus']) {
    const a = segment.meta.analysis[name];
    const b = other.meta.analysis[name];
    if (a == null) { assert.equal(b, a); continue; }
    worst = Math.max(worst, Math.abs(b / a - 1));
  }
  if (segment.meta.analysis.rigid?.weight) worst = Math.max(worst, Math.abs(other.meta.analysis.rigid.weight / segment.meta.analysis.rigid.weight - 1));
});
assert.ok(worst < 1e-12, `kgf/cm2 restatement must read to the same values (worst ${worst}).`);

// An unknown length label reads through the file factor in the binding too
// (it used to throw there before the adapter could report it).
const inchByFactor = edited((t) => {
  const row = rows(t, 'INPUT_UNITS')[0];
  row.LENGTH = 'millimetre';
});
const bundle = parseAccdbModelHealthSource(inchByFactor, { source: 'accdb-generality-check', fileName: 'probe.ACCDB' });
expectFinding(bundle.geometry, 'warn', 'ACCDB_UNIT_FACTOR_FROM_FILE');
assert.deepEqual(codesOf(bundle.geometry, 'error'), []);
assert.ok(bundle.elementRecords.every((record) => Object.values(record.rawDelta).every(Number.isFinite)));

// --- Through pre-flight: disclosed, not just recorded -----------------------
// An adapter 'warn' with no stated disposition reaches pre-flight as PASS,
// where nobody sees it. Each finding here states its own: CONDITIONAL when it
// changes the results of the cases that are run, ADVISORY when it only marks
// the edge of what is run.
const hangerSource = await readLfeaAccdbSource(
  { name: 'GENERALITY.ACCDB', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
  {
    readTables: async (b, names, log) => {
      const read = structuredClone(await readAccdbNamedTables(b, names, log));
      firstPipe(read).HGR_PTR = 1;
      rows(read, 'INPUT_CONTROL')[0].NOHGRS = 1;
      for (const row of rows(read, 'INPUT_BASIC_ELEMENT_DATA')) row.PRESSURE2 = 5000;
      return read;
    },
  },
);
const preFlight = prepareLfeaAccdbPreFlight(hangerSource, createLfeaAccdbIntake(hangerSource, {
  requestedProfileId: undefined, requestedCaseIds: ['IXP-W'],
}));
const dispositionOf = (code) => preFlight.preparation.findings.find((f) => f.code === code)?.disposition;
assert.equal(dispositionOf('ACCDB_HANGER_NOT_MODELED'), 'CONDITIONAL', 'A dropped hanger must be accepted before the run.');
assert.equal(dispositionOf('ACCDB_EXTRA_OPERATING_CONDITIONS_NOT_ANALYSED'), 'ADVISORY');
assert.notEqual(preFlight.status, 'BLOCK', 'A dropped hanger is disclosed, not a blocker.');

// --- 4. Every new code reads in plain language, with an action ---------------
for (const code of [...findingCodes, 'ACCDB_UNIT_LABEL_FACTOR_DISAGREE']) {
  assert.ok(hasPlainLanguage(code), `${code} needs plain-language text.`);
  assert.ok(lfeaFindingSuggestedAction(code), `${code} needs a suggested action.`);
}

console.log(JSON.stringify({
  check: 'lfea-accdb-generality',
  status: 'PASS',
  compiledRestraintLabels: compiledLabels,
  findingCodes: [...findingCodes].sort(),
  kgfRestatementWorstRelative: worst,
}));

function classifierCompiles(label) {
  const axis = /Z/u.test(label) ? [0, 0, 1] : /Y/u.test(label) ? [0, 1, 0] : [1, 0, 0];
  const classification = classifyRestraint(
    { TYPE: label, NODE: '10', XCOSINE: axis[0], YCOSINE: axis[1], ZCOSINE: axis[2] },
    { fromNodeId: '10', toNodeId: '20' }, null, null,
  );
  const disposition = restraintDispositions(classification)[APPROXIMATE].disposition;
  return disposition === 'IMPLEMENTED_EXACTLY' || disposition === 'IMPLEMENTED_WITH_DECLARED_APPROXIMATION';
}
