#!/usr/bin/env node
/**
 * CAESAR's other operating conditions from an ACCDB (step 4 of
 * docs/NEXT-5-STEPS.md): W+P1+T2, W+P1+T3 and the hydrotest WW+HP, on BM4_L
 * (benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB: T1 120, T2 85, T3 5 °C, P1 11600,
 * HP 22035 kPa).
 *
 * OTHER-01  BM4_L builds IXP-WPT2, IXP-WPT3 and IXP-HYD, labelled; the
 *           default selection stays W, WP and WPT. T3 is colder than
 *           installation, and each temperature carries the mean expansion
 *           coefficient at its own temperature.
 * OTHER-02  T2 set equal to T1 in every element gives IXP-WPT2 equal to
 *           IXP-WPT to 1e-9.
 * OTHER-03  the coefficient a temperature load carries is sealed: changed or
 *           removed, the load is refused; zero is refused when it is sealed.
 * OTHER-04  a case is built only where every element has its value (specified
 *           displacements no longer stop T2/T3: D2 and D3 move with them,
 *           lfea-accdb-displacement-check); rows of a case not built are
 *           blocked and say why, a D2 movement row with the D2 code.
 * OTHER-05  the hydrotest against CAESAR CASE 1 (HYD) WW+HP: water at
 *           1000 kg/m3 without insulation (LFEA_HYDROTEST_WATER_DEFAULT), the
 *           model's own Bourdon setting (BM4_L was run with it on, the default)
 *           and support friction on, its default: CASE 1 carries friction
 *           (85/90 support values inside with it, 36/90 without), where BM4_L's
 *           CASE 2 (W) does not (90/90 without). The supports carry CAESAR's
 *           total to 0.1%.
 *
 * Everything but OTHER-05 runs with support friction off: linear, and quick.
 * OTHER-06  the B31.3 expansion check runs for each operating case
 *           (WPT, WPT2, WPT3 minus WP) and the status says the Code tab names
 *           the governing range. The sealed expansion envelope keeps, at each
 *           point, the largest of the three, is bound to the application's
 *           identity (a tampered one is refused), and is absent with one
 *           operating case.
 *
 * PASS_MARKS are only ever raised (docs/HANDOVER.md, rule 2).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { requireLoadPrimitive, sealLoadPrimitive } from '../src/core/linear-fea-load-case/index.js';
import { DISPLACEMENT_VECTOR_CASE_NOT_BUILT_CODE } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-displacement-loads.js';
import {
  OTHER_TEMPERATURE_INCOMPLETE_CODE,
  otherTemperaturesBuilt,
  withoutUnbuiltOtherTemperature,
} from '../src/core/linear-piping-analysis-consumer/inputxml-linear-other-temperature-cases.js';
import {
  HYDROTEST_INCOMPLETE_CODE,
  hydrotestBuilt,
  hydrotestContentsFor,
  withoutUnbuiltHydrotest,
} from '../src/core/linear-piping-analysis-consumer/inputxml-linear-hydrotest-case.js';
import { LFEA_HYDROTEST_FLUID } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-preparation-load-authorities.js';
import { inputXmlLinearPhysicalLoadCaseProfile } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-physical-profile.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { requireLfeaB31ExpansionEnvelope, sealLfeaB31ExpansionEnvelope } from '../src/lfea/native-b31-expansion-envelope.js';
import { buildLfeaB31CodeSummary } from '../src/lfea/native-b31-summary.js';
import { lfeaB31SummaryPanel } from '../src/lfea/native-b31-summary-view.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { lfeaDefaultRequestedCaseIds } from '../src/workspace/lfea-default-case-selection.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';

const MODEL = 'benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB';
const ALL_CASES = ['IXP-W', 'IXP-WP', 'IXP-WPT', 'IXP-WPT2', 'IXP-WPT3', 'IXP-HYD'];

/** Floors for the hydrotest against CAESAR CASE 1 (counts inside tolerance), set 2026-12-05. */
export const PASS_MARKS = Object.freeze({ reactionsInside: 85, displacementsInside: 319 });

const started = Date.now();
const bytes = readFileSync(MODEL);
const file = (name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
const authorized = (preFlight) => (preFlight.solveAuthorized ? preFlight : authorizeLinearPipingInputXmlPreFlight(preFlight, {
  approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Other operating conditions check.',
}));
const preFlightFor = (source, requestedCaseIds) => prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedCaseIds }));
const executionOf = (state, caseId) => state.execution.caseExecutions.find((row) => row.caseId === caseId).execution;

// OTHER-01
const source = await readLfeaAccdbSource(file('BM4_L.ACCDB'));
const weightOnly = preFlightFor(source, ['IXP-W']);
assert.deepEqual(lfeaDefaultRequestedCaseIds(weightOnly), ['IXP-W', 'IXP-WP', 'IXP-WPT'], 'The default selection stays W, WP and WPT.');
const preFlight = authorized(preFlightFor(source, ALL_CASES));
const physical = preFlight.preparation.physicalPreparation;
const caseOf = (caseId) => physical.physicalCases.find((row) => row.caseId === caseId);
for (const [caseId, role, label] of [
  ['IXP-WPT2', 'WEIGHT_PRESSURE_TEMPERATURE_2', 'W+P1+T2'],
  ['IXP-WPT3', 'WEIGHT_PRESSURE_TEMPERATURE_3', 'W+P1+T3'],
  ['IXP-HYD', 'WEIGHT_HYDROTEST', 'WW+HP'],
]) {
  assert.equal(caseOf(caseId)?.caseRole, role, `${caseId} is built as ${role}.`);
  assert.equal(caseOf(caseId).loadCase.presentation.label, label);
}
const rows = (prefix) => physical.loadLedger.filter((row) => row.ledgerId.startsWith(prefix));
const t1 = rows('IXLOAD:THERMAL:');
const t2 = rows('IXLOAD:THERMAL-T2:');
const t3 = rows('IXLOAD:THERMAL-T3:');
assert.ok(t2.length === t1.length && t3.length === t1.length && t1.length > 0);
assert.ok([...t2, ...t3].every((row) => row.disposition === 'COMPILED'), 'Every T2/T3 row compiles.');
assert.ok(t3.every((row) => row.evidence.deltaTemperature < 0), 'T3 (5 °C) is below installation: a cold case.');
const coefficient = (ledger) => ledger[0].evidence.coefficientPerKelvin;
assert.ok(coefficient(t1) > coefficient(t2) && coefficient(t2) > coefficient(t3), 'Each temperature has its own mean coefficient.');
const t2Primitive = caseOf('IXP-WPT2').loadCase.primitives.find((row) => row.kind === 'TEMPERATURE');
assert.equal(t2Primitive.meanExpansionCoefficient, coefficient(t2));
const hydroRows = rows('IXLOAD:HYDROTEST:');
assert.ok(hydroRows.length === t1.length && hydroRows.every((row) => row.limitationCode === LFEA_HYDROTEST_FLUID.sourceId));
assert.match(caseOf('IXP-HYD').loadCase.presentation.description, /without insulation, full of water at 1000 kg\/m3 \(LFEA_HYDROTEST_WATER_DEFAULT/u);
console.log('LFEA-OTHER-01 PASS BM4_L builds W+P1+T2, W+P1+T3 and WW+HP, labelled; the default selection is unchanged');

// OTHER-02
const sameT2 = await readLfeaAccdbSource(file('BM4_L-T2-equals-T1.ACCDB'), {
  readTables: async (...args) => {
    const tables = await readAccdbNamedTables(...args);
    const element = tables.INPUT_BASIC_ELEMENT_DATA;
    return { ...tables, INPUT_BASIC_ELEMENT_DATA: { ...element, rows: element.rows.map((row) => ({ ...row, TEMP_EXP_C2: row.TEMP_EXP_C1 })) } };
  },
});
const sameState = createLfeaNativeExecutionAuthority({ supportFriction: false })
  .run(authorized(preFlightFor(sameT2, ['IXP-W', 'IXP-WP', 'IXP-WPT', 'IXP-WPT2'])));
assert.equal(sameState.currentness, 'CURRENT', sameState.error ?? sameState.reason ?? '');
for (const field of ['displacement', 'reactions']) {
  const t1Rows = executionOf(sameState, 'IXP-WPT')[field];
  const t2Rows = executionOf(sameState, 'IXP-WPT2')[field];
  const scale = Math.max(...t1Rows.map((row) => Math.abs(row.value)));
  assert.equal(t1Rows.length, t2Rows.length);
  const worst = Math.max(...t1Rows.map((row, index) => Math.abs(row.value - t2Rows[index].value)));
  assert.ok(worst <= 1e-9 * scale, `T2 = T1: IXP-WPT2 ${field} equal IXP-WPT to 1e-9 (worst ${worst / scale}).`);
}
console.log('LFEA-OTHER-02 PASS with T2 = T1, W+P1+T2 equals W+P1+T1 to 1e-9');

// OTHER-03
const refused = (code, action) => assert.throws(action, (error) => [error.code, error.resultCode, error.message].some((text) => String(text).includes(code)), code);
requireLoadPrimitive(t2Primitive);
refused('LOAD_CASE_HASH_MISMATCH', () => requireLoadPrimitive({ ...t2Primitive, meanExpansionCoefficient: t2Primitive.meanExpansionCoefficient * 1.01 }));
const { meanExpansionCoefficient: removed, ...withoutCoefficient } = t2Primitive;
assert.ok(removed > 0);
refused('LOAD_CASE_HASH_MISMATCH', () => requireLoadPrimitive(withoutCoefficient));
const { semanticHash: sealedHash, limitations: unusedLimitations, ...unsealed } = t2Primitive;
assert.ok(Array.isArray(unusedLimitations));
const sealContext = { profile: inputXmlLinearPhysicalLoadCaseProfile(), modelReference: caseOf('IXP-WPT2').loadCase.modelReference };
assert.equal(sealLoadPrimitive(unsealed, sealContext).semanticHash, sealedHash, 'Re-sealing the T2 load reproduces its hash.');
refused('LOAD_CASE_TEMPERATURE_STATE_INVALID', () => sealLoadPrimitive({ ...unsealed, meanExpansionCoefficient: 0 }, sealContext));
console.log('LFEA-OTHER-03 PASS the coefficient each temperature load carries is sealed');

// OTHER-04
const two = { segmentBindings: [{}, {}] };
assert.deepEqual([...otherTemperaturesBuilt({ thermal2: [1, 2], thermal3: [1] }, two)], ['T2']);
assert.deepEqual([...otherTemperaturesBuilt({ thermal2: [1, 2], thermal3: [1, 2] }, two)], ['T2', 'T3']);
const t2Row = { ledgerId: 'IXLOAD:THERMAL-T2:S1', disposition: 'COMPILED', primitiveIds: ['E1-T2'], limitationCode: null };
assert.equal(withoutUnbuiltOtherTemperature(t2Row, new Set()).limitationCode, OTHER_TEMPERATURE_INCOMPLETE_CODE);
assert.equal(withoutUnbuiltOtherTemperature(t2Row, new Set(['T2'])), t2Row);
const d3Row = { ledgerId: 'IXLOAD:DISPLACEMENT-D3:X', disposition: 'COMPILED_WITH_DECLARED_LIMITATION', primitiveIds: ['D3-X-UY'], limitationCode: 'L' };
assert.equal(withoutUnbuiltOtherTemperature(d3Row, new Set(['T2'])).limitationCode, DISPLACEMENT_VECTOR_CASE_NOT_BUILT_CODE);
assert.equal(withoutUnbuiltOtherTemperature(d3Row, new Set(['T3'])), d3Row);
assert.equal(hydrotestBuilt({ hydrotestWeight: [1], hydrotestPressure: [1] }, two), false);
assert.equal(hydrotestBuilt({ hydrotestWeight: [1, 2], hydrotestPressure: [] }, two), false);
assert.equal(hydrotestBuilt({ hydrotestWeight: [1, 2], hydrotestPressure: [1] }, two), true);
const hydroRow = { ledgerId: 'IXLOAD:HYDROTEST:S1', disposition: 'COMPILED_WITH_DECLARED_LIMITATION', primitiveIds: ['E1-WW'], limitationCode: 'X' };
assert.deepEqual(withoutUnbuiltHydrotest(hydroRow, false), { ...hydroRow, disposition: 'BLOCKED', primitiveIds: [], limitationCode: HYDROTEST_INCOMPLETE_CODE });
assert.deepEqual(hydrotestContentsFor([{ primitiveId: 'E1-WW' }]), { fluidDensity: 1000, insulationDensity: 0 });
assert.equal(hydrotestContentsFor([{ primitiveId: 'E1-W' }]), undefined);
console.log('LFEA-OTHER-04 PASS a case is built only where every element has its value, and blocked rows say why');

// OTHER-05
const hydroState = createLfeaNativeExecutionAuthority().run(authorized(preFlightFor(source, ['IXP-HYD'])));
assert.equal(hydroState.currentness, 'CURRENT', hydroState.error ?? hydroState.reason ?? '');
const output = await readAccdbNamedTables(new Uint8Array(bytes), ['OUTPUT_RESTRAINTS_SUMMARY', 'OUTPUT_DISPLACEMENTS'], []);
const label = (id) => String(id).match(/(\d+)\D*$/u)?.[1] ?? String(id);
const nodeOf = (row) => String(Math.round(row.NODE));
const byNode = (values) => {
  const map = new Map();
  for (const row of values) {
    const node = label(row.nodeId);
    if (!map.has(node)) map.set(node, {});
    map.get(node)[row.dof] = (map.get(node)[row.dof] ?? 0) + row.value;
  }
  return map;
};
const inside = (row, floor) => Math.abs(row.ours - row.cii) <= Math.max(0.05 * Math.abs(row.cii), floor);
const hydro = executionOf(hydroState, 'IXP-HYD');
const reactions = byNode(hydro.reactions);
const displacements = byNode(hydro.displacement);
const support = [];
for (const row of output.OUTPUT_RESTRAINTS_SUMMARY.rows.filter((item) => String(item.CASE).startsWith('CASE 1 (HYD)'))) {
  const ours = reactions.get(nodeOf(row)) ?? {};
  for (const [dof, field] of [['UX', 'FX'], ['UY', 'FY'], ['UZ', 'FZ']]) support.push({ dof, ours: ours[dof] ?? 0, cii: -row[field] });
}
const moved = [];
for (const row of output.OUTPUT_DISPLACEMENTS.rows.filter((item) => String(item.CASE).startsWith('CASE 1 (HYD)'))) {
  const ours = displacements.get(nodeOf(row));
  if (!ours) continue;
  for (const [dof, field] of [['UX', 'DX'], ['UY', 'DY'], ['UZ', 'DZ']]) moved.push({ ours: (ours[dof] ?? 0) * 1000, cii: row[field] });
}
assert.ok(support.length === 90 && moved.length === 330, `CAESAR CASE 1 read (${support.length} support values, ${moved.length} displacements).`);
const vertical = (key) => support.filter((row) => row.dof === 'UY').reduce((total, row) => total + row[key], 0);
assert.ok(Math.abs(vertical('ours') / vertical('cii') - 1) < 1e-3, `Hydrotest vertical support load ${vertical('ours')} N, CAESAR ${vertical('cii')} N.`);
const supportFloor = 0.005 * Math.max(...support.map((row) => Math.abs(row.cii)));
const movedFloor = 0.01 * Math.max(...moved.map((row) => Math.abs(row.cii)));
const supportInside = support.filter((row) => inside(row, supportFloor)).length;
const movedInside = moved.filter((row) => inside(row, movedFloor)).length;
assert.ok(supportInside >= PASS_MARKS.reactionsInside, `Hydrotest: ${supportInside} support values inside, mark ${PASS_MARKS.reactionsInside}.`);
assert.ok(movedInside >= PASS_MARKS.displacementsInside, `Hydrotest: ${movedInside} displacements inside, mark ${PASS_MARKS.displacementsInside}.`);
console.log(`LFEA-OTHER-05 PASS hydrotest vs CAESAR CASE 1: ${supportInside}/90 support values, ${movedInside}/330 displacements inside`);

// OTHER-06
const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight);
assert.equal(state.currentness, 'CURRENT', state.error ?? state.reason ?? '');
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, state);
const b31 = createLfeaNativeB31PublicationAuthority();
const runtime = {
  preFlight, b31, sourceController: { getPreFlight: () => preFlight },
  executionAuthority: { getState: () => state, run: () => state },
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => b31.publish(preFlight, state, resultsState),
};
const status = runLfeaPracticalB31Check(runtime, { scMpa: 137.9, shMpa: 137.9 });
const statusText = typeof status === 'string' ? status : JSON.stringify(status);
assert.match(statusText, /IXP-WPT, IXP-WPT2, IXP-WPT3 minus IXP-WP/u, statusText);
assert.match(statusText, /the Code tab names the governing range/u);
const expansionIds = b31.getState().application.results.map((row) => row.checkId).filter((id) => id.startsWith('B31-EXP-'));
for (const caseId of ['IXP-WPT', 'IXP-WPT2', 'IXP-WPT3']) {
  assert.ok(expansionIds.some((id) => id.endsWith(`-${caseId}-IXP-WP`)), `Expansion checks for ${caseId} minus IXP-WP.`);
}
// The envelope over T1-T3, sealed beside the per-temperature ranges.
const application = b31.getState().application;
const envelope = sealLfeaB31ExpansionEnvelope(application);
assert.deepEqual([...envelope.operatingCaseIds], ['IXP-WPT', 'IXP-WPT2', 'IXP-WPT3']);
const rangeRows = application.results.filter((row) => row.codeResult.category === 'DISPLACEMENT_STRESS_RANGE');
assert.equal(envelope.pointCount * 3, rangeRows.length, 'every point has a range per operating case');
for (const point of envelope.points) {
  const own = rangeRows.filter((row) => row.codeResult.componentId === point.componentId && row.codeResult.codePointId === point.codePointId);
  assert.equal(point.utilization, Math.max(...own.map((row) => row.codeResult.utilization)), `${point.codePointId}: the largest range`);
  assert.equal(own.find((row) => row.checkId === point.governingCheckId).actionSource.toCaseId, point.governingCaseId);
}
assert.equal(envelope.governing.utilization, Math.max(...rangeRows.map((row) => row.codeResult.utilization)));
assert.equal(envelope.applicationSemanticHash, application.semanticHash);
assert.equal(requireLfeaB31ExpansionEnvelope(envelope, application), envelope);
const tampered = { ...envelope, points: envelope.points.map((row, index) => (index === 0 ? { ...row, utilization: row.utilization / 2 } : row)) };
assert.throws(() => requireLfeaB31ExpansionEnvelope(tampered, application), { code: 'LFEA_B31_EXPANSION_ENVELOPE_STALE' });
assert.equal(sealLfeaB31ExpansionEnvelope({ ...application, results: application.results.filter((row) => !row.checkId.includes('-IXP-WPT2-') && !row.checkId.includes('-IXP-WPT3-')) }), null,
  'one operating case: no envelope');
const envelopeCard = buildLfeaB31CodeSummary(b31.getState(), preFlight).expansionEnvelope;
assert.equal(envelopeCard.record.semanticHash, envelope.semanticHash);
assert.equal(envelopeCard.governing.ratio, envelope.governing.utilization);
assert.match(envelope.basis, /^LFEA_EXPANSION_ENVELOPE_PER_TEMPERATURE: .*NOT ENGINEER-REVIEWED\.$/u);
// The Code tab card, rendered on a minimal document stand-in.
const element = () => {
  const node = { children: [], dataset: {}, style: {}, textContent: '', title: '', className: '' };
  node.append = (...children) => node.children.push(...children);
  node.addEventListener = () => {};
  return node;
};
const flatten = (node) => [node, ...(node.children ?? []).flatMap((child) => (typeof child === 'object' ? flatten(child) : []))];
const panel = lfeaB31SummaryPanel({ createElement: element }, b31.getState(), preFlight);
const card = flatten(panel).find((node) => node.dataset.role === 'lfea-b31-summary-envelope');
assert.ok(card, 'the Code tab shows the envelope card');
const cardText = flatten(card).map((node) => node.textContent).join(' | ');
assert.match(cardText, new RegExp(`Expansion envelope · ${envelope.pointCount} points over 3 operating cases`, 'u'));
assert.match(cardText, new RegExp(`governs at ${envelope.governingCaseCounts.map((row) => `${row.caseId} ${row.pointCount}`).join(', ')}`, 'u'));
assert.match(cardText, /per-temperature ranges only \(LFEA_EXPANSION_ENVELOPE_PER_TEMPERATURE\)/u);
assert.equal(card.title, envelope.basis);
console.log(`LFEA-OTHER-06 PASS the B31.3 expansion check runs for WPT, WPT2 and WPT3; the sealed envelope keeps the largest of the three at ${envelope.pointCount} points `
  + `(governs: ${envelope.governingCaseCounts.map((row) => `${row.caseId} ${row.pointCount}`).join(', ')}; highest ${envelope.governing.utilization.toFixed(3)})`);

console.log(JSON.stringify({
  check: 'lfea-accdb-other-conditions', status: 'PASS', seconds: Math.round((Date.now() - started) / 1000),
  hydrotest: { supportInside, movedInside, verticalN: { lfea: Math.round(vertical('ours')), caesar: Math.round(vertical('cii')) } },
}));
