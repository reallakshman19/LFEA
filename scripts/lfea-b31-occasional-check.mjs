#!/usr/bin/env node
/**
 * B31.3 occasional check (step 5 of docs/NEXT-5-STEPS-2026-12-06.md).
 *
 * The occasional stress is CAESAR's default ABS combination: the sustained
 * case's SL plus the stress of the seismic increment, an operating
 * combination W+P1+T1 +/- U minus its friction-free twin W+P1+T1 (no
 * friction), CAESAR's CASE 13 - CASE 10. Allowable k Sh, k = 1.33 (owner
 * decision D2, labelled NOT ENGINEER-REVIEWED).
 *
 * OCC-01  Closed form: a 3 m cantilever (BM4_L's section) under 1 g sideways.
 *         At the anchor the increment is the moment w L^2 / 2 alone, so the
 *         occasional stress is the anchor's SUSTAINED stress plus
 *         (w L^2 / 2) / Z on the sustained section, to 1e-9; at the free end
 *         it is the SUSTAINED stress. +U and -U give the same stress. The
 *         allowable is 1.33 Sh exactly; the SL inside is the SUSTAINED
 *         check's stress, cited by its sealed hash.
 * OCC-02  Labels: the status line, the Code tab summary (category
 *         "Occasional", case "SUS + |OCC - base|") and the k source.
 * OCC-03  Refusals: an occasional check whose base is not the friction-free
 *         twin, or that supplies its own SL; CASE_RANGE for OCCASIONAL and
 *         OCCASIONAL_INCREMENT for SUSTAINED.
 * OCC-04  BM4_L with U1-U3: every one of the eight seismic combinations gets
 *         an occasional check at every sustained point; a run without the
 *         twin gets none and the status line says what is missing.
 * OCC-05  Model tab: the twin is offered as "W+P1+T1 (no friction)", not
 *         selected by default, and ticking a seismic case ticks it too.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { canonicalActionSource } from '../src/core/linear-piping-code-application/action-sources.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { buildLfeaB31CodeSummary } from '../src/lfea/native-b31-summary.js';
import { mountLfeaPipelineCaseSelectionPanel } from '../src/workspace/lfea-pipeline-case-selection-panel.js';
import {
  LFEA_OCCASIONAL_FACTOR_SOURCE, deriveLfeaB31AuthorityInput, runLfeaPracticalB31Check,
} from '../src/lfea/practical-b31-check.js';

const BM4L = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS', 'INPUT_UNIFORM',
];
const original = await readAccdbNamedTables(BM4L, TABLES, []);
const UNSET = -1.01010000705719;
const SC = 137.9;
const SH = 120;
const close = (actual, expected, label, scale = Math.abs(expected)) => assert.ok(
  Math.abs(actual - expected) <= 1e-9 * Math.max(1, scale), `${label}: ${actual} vs ${expected}`);

async function preFlightOf(tables, caseIds) {
  const source = await readLfeaAccdbSource(
    { name: 'occasional.accdb', arrayBuffer: async () => BM4L.buffer.slice(0) },
    { readTables: async (_bytes, names) => Object.fromEntries(names.filter((n) => tables[n]).map((n) => [n, structuredClone(tables[n])])) },
  );
  let preFlight = prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedCaseIds: caseIds }));
  assert.notEqual(preFlight.status, 'BLOCK');
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Occasional check.' });
  }
  return preFlight;
}

/** Run the cases and the practical code check, as the Code tab does. */
function codeCheck(preFlight, caseIds) {
  const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight, { requestedCaseIds: caseIds });
  assert.equal(state.currentness, 'CURRENT', state.error ?? state.reason ?? '');
  const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, state);
  const b31 = createLfeaNativeB31PublicationAuthority();
  const runtime = {
    sourceController: { getPreFlight: () => preFlight },
    executionAuthority: { getState: () => state, run: () => state },
    stageNativeB31Authority: (input) => b31.stage(preFlight, input),
    authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
    publishNativeB31Application: () => b31.publish(preFlight, state, resultsState),
  };
  const status = runLfeaPracticalB31Check(runtime, { scMpa: SC, shMpa: SH });
  return { status, b31, state: b31.getState() };
}

const uniformRows = (vectors) => ({
  columns: original.INPUT_UNIFORM.columns,
  rows: vectors.map(([x, y, z], index) => ({
    JOBNAME: 'CHECK', ISSUE_NO: '', UPDATE_TIME: '', UNIF_PTR: 1, VECTOR_NUM: index + 1,
    UX: x ?? UNSET, UY: y ?? UNSET, UZ: z ?? UNSET, UTYPE: 1,
  })),
});
const empty = (name) => ({ columns: original[name].columns, rows: [] });

/** BM4_L's element 4 as a cantilever from 10 (anchored) to 20, 1 g in Z. */
function cantilever(length) {
  const first = original.INPUT_BASIC_ELEMENT_DATA.rows[0];
  const own = original.INPUT_BASIC_ELEMENT_DATA.rows.find((row) => row.ELEMENTID === 4);
  const merged = Object.fromEntries(Object.entries(own).map(([key, value]) => [
    key, Math.abs(Number(value) - UNSET) < 1e-3 ? first[key] : value]));
  const row = {
    ...merged, ELEMENTID: 1, FROM_NODE: 10, TO_NODE: 20, DELTA_X: -length * 1000, DELTA_Y: 0, DELTA_Z: 0,
    BEND_PTR: 0, RIGID_PTR: 0, REST_PTR: 1, DISP_PTR: 0, FORCMNT_PTR: 0, ULOAD_PTR: 1, SIF_PTR: 0, HGR_PTR: 0, REDUCER_PTR: 0,
  };
  const anchor = original.INPUT_RESTRAINTS.rows.find((r) => r.RES_TYPEID === 1);
  return {
    ...Object.fromEntries(['INPUT_BENDS', 'INPUT_FORCMNT', 'INPUT_OFFSETS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_REDUCERS'].map((n) => [n, empty(n)])),
    INPUT_UNITS: original.INPUT_UNITS,
    INPUT_CONTROL: { columns: original.INPUT_CONTROL.columns, rows: [{ ...original.INPUT_CONTROL.rows[0], NUMELT: 1, NUMBEND: 0, NUMRIGID: 0, NUMREST: 1, NUMFORCMNT: 0, NUMUNFLOAD: 1, NUMISECT: 0 }] },
    INPUT_BASIC_ELEMENT_DATA: { columns: original.INPUT_BASIC_ELEMENT_DATA.columns, rows: [row] },
    INPUT_NODAL_COORDINATES: { columns: original.INPUT_NODAL_COORDINATES.columns, rows: [{
      ...original.INPUT_NODAL_COORDINATES.rows[0], FROM_NODE: 10, TO_NODE: 20,
      FROM_NODE_X: 0, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: -length * 1000, TO_NODE_Y: 0, TO_NODE_Z: 0,
    }] },
    INPUT_RESTRAINTS: { columns: original.INPUT_RESTRAINTS.columns, rows: [{ ...anchor, NODE_NUM: 10, REST_PTR: 1, FRIC_COEF: UNSET }] },
    INPUT_UNIFORM: uniformRows([[null, null, 1]]),
  };
}

// OCC-01 ---------------------------------------------------------------------
const L = 3;
const CANTILEVER_CASES = ['IXP-WP', 'IXP-WPT', 'IXP-WPT.NF', 'IXP-WPT.PU1', 'IXP-WPT.MU1'];
const pipe = await preFlightOf(cantilever(L), CANTILEVER_CASES);
const w = pipe.preparation.sourcePreparation.loadBindings[0].gravity.lineForcePerLength;
const run = codeCheck(pipe, CANTILEVER_CASES);
const results = new Map(run.state.application.results.map((row) => [row.checkId, row]));
const checks = new Map(run.state.authority.checks.map((row) => [row.checkId, row]));
const find = (prefix, suffix) => [...results.values()].find((row) => row.checkId.startsWith(prefix) && row.checkId.endsWith(suffix));
const occAnchor = find('B31-OCC-', '-I-IXP-WPT.PU1');
const occAnchorMinus = find('B31-OCC-', '-I-IXP-WPT.MU1');
const occFree = find('B31-OCC-', '-J-IXP-WPT.PU1');
const susAnchor = find('B31-SUS-', '-I-IXP-WP');
const susFree = find('B31-SUS-', '-J-IXP-WP');
assert.ok(occAnchor && occAnchorMinus && occFree && susAnchor && susFree, [...results.keys()].join(', '));
assert.equal([...results.keys()].filter((id) => id.startsWith('B31-OCC-')).length, 4, 'two combinations, two ends');
const dims = checks.get(occAnchor.checkId).sustainedSectionResolution.dimensions;
const di = dims.outerDiameter - 2 * dims.wallThickness;
const Z = (Math.PI / 32) * (dims.outerDiameter ** 4 - di ** 4) / dims.outerDiameter;
const incrementMoment = w * L * L / 2;
const occ = occAnchor.codeResult;
close(occ.calculatedStress, susAnchor.codeResult.calculatedStress + incrementMoment / Z, 'anchor: SL + (w L^2 / 2) / Z', occ.calculatedStress);
close(occAnchorMinus.codeResult.calculatedStress, occ.calculatedStress, '-U1 gives the stress of +U1', occ.calculatedStress);
close(occFree.codeResult.calculatedStress, susFree.codeResult.calculatedStress, 'free end: no increment, SL alone', occFree.codeResult.calculatedStress);
close(occ.allowableStress, 1.33 * SH * 1e6, 'allowable 1.33 Sh');
assert.equal(occ.category, 'OCCASIONAL');
const sum = occ.limitations.find((row) => row.code === 'CODE_ENGINE_OCCASIONAL_SUSTAINED_ABS_SUM');
assert.ok(sum, 'the ABS sum is disclosed');
assert.equal(sum.details.sustainedStress, susAnchor.codeResult.calculatedStress, 'SL is the SUSTAINED check\'s own stress, exactly');
assert.equal(sum.details.sustainedStressSource, `B31_SUSTAINED_SL:IXP-WP:${susAnchor.codeResult.semanticHash}`, 'SL cited by the sealed hash');
assert.equal(occ.stressTerms.pressure, 0, 'the increment carries no pressure');
assert.deepEqual({ ...occAnchor.actionSource }, { kind: 'OCCASIONAL_INCREMENT', sustainedCaseId: 'IXP-WP', fromCaseId: 'IXP-WPT.NF', toCaseId: 'IXP-WPT.PU1' });
assert.equal(occAnchor.sourceRecoveryHashes.length, 3, 'sustained, base and combination recoveries are sealed');
console.log(`LFEA-OCC-01 PASS cantilever ${L} m: anchor ${(susAnchor.codeResult.calculatedStress / 1e6).toFixed(3)} + ${(incrementMoment / Z / 1e6).toFixed(3)} MPa `
  + `= ${(occ.calculatedStress / 1e6).toFixed(3)} MPa (SL + wL²/2Z, to 1e-9), allowable 1.33 Sh = ${(occ.allowableStress / 1e6).toFixed(1)} MPa`);

// OCC-02 ---------------------------------------------------------------------
assert.match(run.status, /B31\.3 occasional check: 4 check\(s\), occasional SL\(IXP-WP\) \+ \|seismic increment\| \(each of 2 uniform-load case\(s\) minus IXP-WPT\.NF, without friction\)/u, run.status);
assert.match(run.status, /allowable k Sh, k = 1\.33 \(NOT ENGINEER-REVIEWED \(LFEA default D2/u, run.status);
assert.ok(LFEA_OCCASIONAL_FACTOR_SOURCE.startsWith('NOT ENGINEER-REVIEWED'));
assert.deepEqual(run.state.authority.codeProfile.occasionalDurationFactors.map((row) => ({ ...row, durationFactor: { ...row.durationFactor } })), [{
  occasionalCategoryId: 'LFEA_SEISMIC_UNIFORM_G', durationFactor: { value: 1.33, source: LFEA_OCCASIONAL_FACTOR_SOURCE },
}]);
const summary = buildLfeaB31CodeSummary(run.state, pipe);
const card = summary.categories.find((row) => row.category === 'OCCASIONAL');
assert.equal(card.label, 'Occasional');
assert.equal(card.checkCount, 4);
assert.equal(card.governing.caseLabel.replace(/IXP-WPT\.[PM]U1/u, 'X'), 'IXP-WP + |X − IXP-WPT.NF|');
assert.match(run.state.authorization.reason, /allowable k Sh, k = 1\.33/u);
console.log(`LFEA-OCC-02 PASS labels: status line, summary card "${card.label}" (${card.governing.caseLabel}), k = 1.33 ${LFEA_OCCASIONAL_FACTOR_SOURCE}`);

// OCC-03 ---------------------------------------------------------------------
const derived = deriveLfeaB31AuthorityInput(pipe, { scMpa: SC, shMpa: SH }, { caseIds: CANTILEVER_CASES });
const occCheck = run.state.authority.checks.find((row) => row.category === 'OCCASIONAL');
const stageWith = (change) => () => run.b31.stage(pipe, { ...derived.input, checks: [...derived.input.checks, { ...occCheck, ...change }] });
assert.throws(stageWith({ actionSource: { ...occCheck.actionSource, fromCaseId: 'IXP-WPT' } }), { code: 'LFEA_NATIVE_B31_RANGE_CASE_ROLE_INVALID' },
  'the base must be the friction-free twin');
assert.throws(stageWith({ sustainedStress: { value: 1, source: 'X' } }), { code: 'LFEA_NATIVE_B31_CATEGORY_FIELDS_INVALID' },
  'SL comes from the sustained case, never supplied');
assert.throws(() => canonicalActionSource({ kind: 'CASE_RANGE', fromCaseId: 'A', toCaseId: 'B' }, 'OCCASIONAL', 'check'),
  { code: 'PIPING_B31_RANGE_CATEGORY_INVALID' });
assert.throws(() => canonicalActionSource({ kind: 'OCCASIONAL_INCREMENT', sustainedCaseId: 'S', fromCaseId: 'A', toCaseId: 'B' }, 'SUSTAINED', 'check'),
  { code: 'PIPING_B31_OCCASIONAL_INCREMENT_CATEGORY_INVALID' });
assert.throws(() => canonicalActionSource({ kind: 'OCCASIONAL_INCREMENT', sustainedCaseId: 'A', fromCaseId: 'A', toCaseId: 'B' }, 'OCCASIONAL', 'check'),
  { code: 'PIPING_B31_OCCASIONAL_INCREMENT_CASES_INVALID' });
console.log('LFEA-OCC-03 PASS refusals: a base that is not the twin, a supplied SL, CASE_RANGE for OCCASIONAL, an increment for SUSTAINED');

// OCC-04 ---------------------------------------------------------------------
const withUniform = {
  ...original,
  INPUT_BASIC_ELEMENT_DATA: {
    ...original.INPUT_BASIC_ELEMENT_DATA,
    rows: original.INPUT_BASIC_ELEMENT_DATA.rows.map((row, index) => (index === 0 ? { ...row, ULOAD_PTR: 1 } : row)),
  },
  INPUT_CONTROL: { ...original.INPUT_CONTROL, rows: [{ ...original.INPUT_CONTROL.rows[0], NUMUNFLOAD: 1 }] },
  INPUT_UNIFORM: uniformRows([[0.16, null, null], [null, 0.107, null], [null, null, 0.16]]),
};
const probe = await preFlightOf(withUniform, ['IXP-W']);
const seismicIds = probe.preparation.physicalPreparation.physicalCases
  .filter((row) => row.caseRole === 'WEIGHT_PRESSURE_TEMPERATURE_UNIFORM').map((row) => row.caseId);
assert.equal(seismicIds.length, 8, 'CAESAR\'s eight seismic combinations');
const BM4L_CASES = ['IXP-WP', 'IXP-WPT', 'IXP-WPT.NF', ...seismicIds];
const bm4l = codeCheck(await preFlightOf(withUniform, BM4L_CASES), BM4L_CASES);
const ids = bm4l.state.application.results.map((row) => row.checkId);
const sustainedCount = ids.filter((id) => id.startsWith('B31-SUS-') && id.endsWith('-IXP-WP')).length;
const occIds = ids.filter((id) => id.startsWith('B31-OCC-'));
assert.equal(occIds.length, 8 * sustainedCount, 'every combination at every sustained point');
for (const caseId of seismicIds) assert.ok(occIds.some((id) => id.endsWith(`-${caseId}`)), caseId);
const occRows = bm4l.state.application.results.filter((row) => row.codeResult.category === 'OCCASIONAL');
assert.ok(occRows.every((row) => Number.isFinite(row.codeResult.utilization) && row.codeResult.utilization > 0));
const governing = buildLfeaB31CodeSummary(bm4l.state, probe).categories.find((row) => row.category === 'OCCASIONAL').governing;
const noTwin = codeCheck(await preFlightOf(withUniform, ['IXP-WP', 'IXP-WPT', seismicIds[0]]), ['IXP-WP', 'IXP-WPT', seismicIds[0]]);
assert.equal(noTwin.state.application.results.filter((row) => row.codeResult.category === 'OCCASIONAL').length, 0);
assert.match(noTwin.status, /No occasional check: it needs W\+P1\+T1 \(no friction\) in the run with the uniform-load cases\./u, noTwin.status);
console.log(`LFEA-OCC-04 PASS BM4_L with U1-U3: ${occIds.length} occasional checks (8 combinations x ${sustainedCount} points), `
  + `governing ${governing.kind} ${governing.node} ${governing.ratio.toFixed(3)} (${governing.caseLabel}); without the twin, none, and the status says why`);

// OCC-05 ---------------------------------------------------------------------
// Model tab: ticking a seismic case ticks its friction-free twin (minimal document stand-in).
const element = () => {
  const node = { children: [], dataset: {}, style: {}, textContent: '', checked: false, listeners: {} };
  node.append = (...children) => node.children.push(...children);
  node.replaceChildren = (...children) => { node.children = [...children]; };
  node.addEventListener = (type, handler) => { node.listeners[type] = handler; };
  return node;
};
const flatten = (node) => [node, ...(node.children ?? []).flatMap((child) => (typeof child === 'object' ? flatten(child) : []))];
const doc = { createElement: element, defaultView: null };
const host = element();
const panel = mountLfeaPipelineCaseSelectionPanel(host, { getPreFlight: () => probe, documentRef: doc });
const rowFor = (caseId) => flatten(host).find((node) => node.dataset.caseId === caseId);
assert.equal(rowFor('IXP-WPT.NF').children[1].textContent, 'W+P1+T1 (no friction)');
assert.equal(panel.getSelectedCaseIds().includes('IXP-WPT.NF'), false, 'the twin is not selected by default');
const box = rowFor(seismicIds[0]).children[0];
box.checked = true;
box.listeners.change();
assert.ok(panel.getSelectedCaseIds().includes(seismicIds[0]) && panel.getSelectedCaseIds().includes('IXP-WPT.NF'),
  'ticking a seismic case ticks the twin');
assert.equal(rowFor('IXP-WPT.NF').children[0].checked, true, 'the twin shows ticked');
console.log('LFEA-OCC-05 PASS Model tab: "W+P1+T1 (no friction)" is offered, not selected by default, and ticked with a seismic case');

console.log(JSON.stringify({ check: 'lfea-b31-occasional', status: 'PASS', bm4lOccasionalChecks: occIds.length, governingRatio: Number(governing.ratio.toFixed(4)) }));
