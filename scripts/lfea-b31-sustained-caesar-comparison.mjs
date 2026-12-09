#!/usr/bin/env node
/**
 * B31.3 SUSTAINED (W+P) stresses vs CAESAR II output for BM1, BM4 and BM4_L.
 * The pressure term must match CAESAR SLP on the nominal-less-corrosion wall;
 * the total code stress is held to the tolerances measured when each
 * comparison was recorded (moment differences come from the solver, e.g.
 * BM4 support friction, and from fittings).
 *
 * BM4_L (benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB) is the friction-free
 * reference: its CASE 6 (SUS) W+P1 is linear, and its ACCDB carries CAESAR's
 * reducer records, which the BM4 InputXML export drops. It runs with support
 * friction off; BM1 (CASE 4) and BM4 (CASE 17) carry friction in CAESAR and
 * run with it on, LFEA's default (BM1 also once with it off, as first measured).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { lfeaB31EndFittings } from '../src/lfea/practical-b31-fittings.js';
import { createCaesarEndKey } from './lfea-caesar-end-key.mjs';
import { sealInputXmlProductionBendFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-bend-factor-authority.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import {
  createLinearPipingAccdbSession,
  prepareLinearPipingAccdbPreFlight,
} from '../src/workspace/linear-piping-accdb-intake.js';

const BM4L_ACCDB = 'benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB';
const ACCDB_MODEL_TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS',
];

function authorized(preFlight) {
  return preFlight.solveAuthorized ? preFlight : authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'Practical B31 check.',
  });
}

function runtimeFor(preFlight, authorityOptions = {}) {
  const executionAuthority = createLfeaNativeExecutionAuthority(authorityOptions);
  const executionState = executionAuthority.run(preFlight);
  const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
  const b31 = createLfeaNativeB31PublicationAuthority();
  return {
    preFlight, b31,
    sourceController: { getPreFlight: () => preFlight },
    executionAuthority,
    stageNativeB31Authority: (input) => b31.stage(preFlight, input),
    authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
    publishNativeB31Application: () => b31.publish(preFlight, executionState, resultsState),
  };
}

function inputXmlPreFlight(path, prepareOptions = {}) {
  return authorized(prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
    { fileName: path, content: readFileSync(path, 'utf8') }, { requestedCaseIds: ['IXP-W', 'IXP-WP'] },
  ), prepareOptions));
}

/** CAESAR code stress and SLP per element end, MPa, from an InputXML-run XML output. */
function caesarXmlSustained(outPath, susLabel, nextLabel) {
  const xml = readFileSync(outPath, 'utf8');
  const sus = xml.slice(xml.indexOf(`LOADCASE="${susLabel}`), xml.indexOf(`LOADCASE="${nextLabel}`));
  const rows = new Map();
  for (const m of sus.matchAll(/FROM_NODE="(\d+)" TO_NODE="(\d+)"[^>]*>\s*<AXIAL_STRESS[^>]*>\s*<BENDING_STRESS[^>]*>\s*<TORSION_STRESS[^>]*>\s*<HOOP_STRESS[^>]*>\s*<MAX_STRESS_INTENSITY[^>]*>\s*<CODE_STRESS FROM="([-\d.]+)" TO="([-\d.]+)"/g)) {
    rows.set(`${m[1]}-${m[2]}`, { codeI: +m[3] / 1e3, codeJ: +m[4] / 1e3 });
  }
  for (const m of sus.matchAll(/FROM_NODE="(\d+)" TO_NODE="(\d+)"[^>]*>\s*<AXIAL_STRESS[^>]*>\s*<SLP FROM="([-\d.]+)" TO="([-\d.]+)"/g)) {
    const key = `${m[1]}-${m[2]}`;
    rows.set(key, { ...rows.get(key), slpI: +m[3] / 1e3, slpJ: +m[4] / 1e3 });
  }
  return rows;
}

/** Every mapped end's sustained stress with the bending indices replaced by indexOf(i), against CAESAR. */
function sustainedAtIndex(runtime, caesar, indexOf) {
  const structural = runtime.preFlight.preparation.structuralPreparation;
  const caesarEndKey = createCaesarEndKey(runtime.preFlight, new Set(caesar.keys()));
  const errors = runtime.b31.getState().application.results
    .filter((row) => row.codeResult.stressTerms.pressure > 0)
    .flatMap((row) => {
      const [, elementId, lfeaEnd] = row.checkId.match(/^B31-SUS-(.+)-([IJ])-IXP-WP$/u);
      const mapped = caesarEndKey(structural.segmentBindings.find((x) => x.elementId === elementId), lfeaEnd);
      const reference = mapped ? caesar.get(mapped.key)?.[`code${mapped.end}`] : undefined;
      if (!(reference > 0)) return [];
      const { stressTerms: t, factors: f } = row.codeResult;
      const scaled = (term, index) => term * indexOf(index) / index;
      const stress = Math.abs(t.axial + t.pressure)
        + Math.hypot(scaled(t.inPlaneBending, f.inPlaneSif), scaled(t.outOfPlaneBending, f.outOfPlaneSif), t.torsional);
      return [Math.abs(stress / 1e6 - reference) / reference];
    });
  return {
    checks: errors.length,
    within1Pct: errors.filter((value) => value <= 0.01).length,
    maxPct: +(Math.max(...errors) * 100).toFixed(2),
  };
}

function compare(name, runtime, caesar) {
  runLfeaPracticalB31Check(runtime, { scMpa: 137.9, shMpa: 137.9 });
  const structural = runtime.preFlight.preparation.structuralPreparation;
  const caesarEndKey = createCaesarEndKey(runtime.preFlight, new Set(caesar.keys()));
  const rows = runtime.b31.getState().application.results
    .filter((row) => row.codeResult.stressTerms.pressure > 0)
    .map((row) => {
      const [, elementId, lfeaEnd] = row.checkId.match(/^B31-SUS-(.+)-([IJ])-IXP-WP$/u);
      const binding = structural.segmentBindings.find((x) => x.elementId === elementId);
      const mapped = caesarEndKey(binding, lfeaEnd);
      const key = mapped?.key ?? `${binding.startNodeId}-${binding.endNodeId}`;
      const end = mapped?.end ?? lfeaEnd;
      const reference = mapped ? caesar.get(key) : undefined;
      return {
        key, end, kind: binding.componentKind,
        lfea: row.codeResult.calculatedStress / 1e6, sp: row.codeResult.stressTerms.pressure / 1e6,
        caesar: reference?.[`code${end}`], slp: reference?.[`slp${end}`],
      };
    });
  const mapped = rows.filter((row) => row.caesar > 0 && row.slp > 0);
  const rel = (a, b) => Math.abs(a - b) / b;
  const measure = (list) => ({
    checks: list.length,
    slpWithin0p1Pct: list.filter((row) => rel(row.sp, row.slp) <= 1e-3).length,
    within1Pct: list.filter((row) => rel(row.lfea, row.caesar) <= 0.01).length,
    within5Pct: list.filter((row) => rel(row.lfea, row.caesar) <= 0.05).length,
    maxPct: +(Math.max(...list.map((row) => rel(row.lfea, row.caesar))) * 100).toFixed(1),
  });
  const summary = {
    name, ...measure(mapped),
    unmapped: rows.filter((row) => !mapped.includes(row)).map((row) => `${row.key} ${row.end}`),
    fittings: measure(mapped.filter((row) => row.kind !== 'STRAIGHT_PIPE' && row.kind !== 'BEND')),
    // Bend leads and arc chords (checked since 2026-11-28), apart so the
    // earlier tolerances keep measuring what they measured.
    bends: measure(mapped.filter((row) => row.kind === 'BEND')),
    others: measure(mapped.filter((row) => row.kind !== 'BEND')),
  };
  console.log(JSON.stringify(summary));
  return summary;
}

// BM1 first as measured before support friction (friction off, LFEA's default
// Bourdon): these marks stay as a guard on that path. BM1 with friction follows.
const bm1 = compare('BM1', runtimeFor(inputXmlPreFlight('benchmarks/LFEA/BM1/BM1_InputXML.xml'), { supportFriction: false }),
  caesarXmlSustained('benchmarks/LFEA/BM1/BM1_CIIOutput.xml', 'CASE 4 (SUS)', 'CASE 5'));
// Bend ends between synthetic arc nodes have no CAESAR row.
const synthetic = (key) => /(^|-)(IX-S|ACCDB\.|IXP\.)/u.test(key.split(' ')[0]);
assert.equal(bm1.others.checks, 18);
assert.ok(bm1.unmapped.every(synthetic), `BM1 unmapped ends are all at synthetic arc nodes: ${bm1.unmapped}`);
assert.equal(bm1.slpWithin0p1Pct, bm1.checks, 'BM1 pressure term equals CAESAR SLP everywhere');
// Re-measured 2026-12-03 with BM1's 20-30 (273.05 to 323.85 mm, no reducer
// record in the InputXML) solved as an inferred ten-cylinder reducer
// (LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE; CAESAR's own hoop stress varies along
// it): within 1% 12 -> 13, within 5% 16 -> 17, worst 10.5% (40-45 J). Marks raised.
assert.ok(bm1.others.within1Pct >= 13 && bm1.others.within5Pct >= 17 && bm1.others.maxPct <= 10.5, 'BM1 sustained stress tolerance');
// BM1 bends (2026-11-28): 12 ends at CAESAR nodes, 5 within 5%, worst 79.3%
// (48-49 I). BM1's CAESAR output is B31.3-2018, whose sustained index is
// 0.75 i (1.99 / 1.66); LFEA's practical profile is B31.3-2022 with B31J,
// index = i (2.66 / 2.21; CAESAR's EXP SIFs are exactly these). At 48 LFEA's
// moment is also about 2.8 times CAESAR's, next to 40-45, BM1's worst
// straight end.
// Recorded worsening 2026-12-03, 79.3% -> 79.5% at 48-49 I: the inferred
// reducer at 20-30 shifts the moments a little, and 48-49 I is the end whose
// moment is already about 2.8 times CAESAR's (NEXT-PHASES P1.4).
// 2026-12-09: 79.5% -> 77.1% with the axial sign at I ends (codePointSectionAction),
// -> 78.5% with arc chords checked on the arc's own axes (lfea-arc-tangent-actions.js).
// That moment is friction: the run below, with CAESAR's friction, has none of it,
// and there every bend end is within 0.2% of CAESAR at CAESAR's index.
assert.ok(bm1.bends.checks === 12 && bm1.bends.within5Pct >= 5 && bm1.bends.maxPct <= 78.5, 'BM1 bends');

// BM1 as CAESAR ran it (2026-12-04): CASE 4 carries support friction at 70
// and 80 (CAESAR FX 1704 / 846 N, FZ 122 / 70 N there), and no pressure
// elongation: with LFEA's default Bourdon (TRANSLATION_AND_ROTATION) the pipe
// would slide over 70 and 80 in Z and friction would put about 4,670 N there,
// where CAESAR has 122 N. So this run uses Bourdon NONE (CAESAR's own default)
// with support friction on, LFEA's default: 70 sticks with FX 1815, FZ -145 N.
// Measured then: straight ends 16 within 1% (13 before), 18/18 within 5% (17),
// worst 1.2% (10.5%); bends 4 within 5% (5 friction-free), worst 29.6% (79.5%).
//
// 2026-12-09 (step 3 of docs/NEXT-5-STEPS-2026-12-08.md): this run also takes
// CAESAR's factor basis. CAESAR's BM1 output is B31.3-2018 and its forces
// match LFEA's without the smooth 90° flexibility correction (moment at 50:
// CAESAR 5473 N.m, LFEA 5485 without, 5862 with). And a sustained check at an
// I end had added a compression to the pressure stress as if it were a
// tension (BM1 50-58 I: 20.19 MPa direct stress, CAESAR 16.58); fixed in
// codePointSectionAction. On the app's default basis (B31J, smooth 90°
// applied) the straight ends now measure 15 within 1%, 18 within 5%, worst
// 1.5% (40-45 I/J -1.2%, 60-70 I +1.5%: the smooth 90° correction, which the
// sign error had been offsetting). On CAESAR's basis, below: higher marks.
const BM1_INPUT = 'benchmarks/LFEA/BM1/BM1_InputXML.xml';
// Measured 2026-12-09: straight ends 17 within 1% (16), 18/18 within 5%, worst
// 1.0% (1.2%); bends 4 within 5%, worst 16.7% (29.6%); at the 2018 index 29 of
// 30 ends within 1%, worst 1.03% (1.38% before arc chords were checked on the
// arc's own axes; every bend end now within 0.2%).
const BM1_AS_RUN = Object.freeze({
  othersWithin1: 17, othersMax: 1.0, bendsWithin5: 4, bendsMax: 16.7, at2018Within1: 29, at2018Max: 1.03,
});
const bm1CaesarBasis = sealInputXmlProductionBendFactorAuthority({
  authorityId: 'LFEA-CHECK-BM1-CAESAR-BASIS-B31_3_2018_APPENDIX_D-SMOOTH90-NO',
  editionProfileId: 'B31_3_2018_APPENDIX_D',
  smooth90FlexibilityCorrection: false,
  sourceId: 'LFEA_CHECK_CAESAR_BM1_BASIS',
  sourceRevision: 'BM1_CIIOutput.xml B31.3 -2018',
});
const bm1AsRun = runtimeFor(inputXmlPreFlight(BM1_INPUT, { bourdonMode: 'NONE', bendFactorAuthority: bm1CaesarBasis }));
const bm1AsRunCaesar = caesarXmlSustained('benchmarks/LFEA/BM1/BM1_CIIOutput.xml', 'CASE 4 (SUS)', 'CASE 5');
const bm1Friction = compare('BM1 as CAESAR ran it: friction, Bourdon NONE, B31.3-2018, no smooth 90', bm1AsRun, bm1AsRunCaesar);
assert.equal(bm1Friction.others.checks, 18);
assert.equal(bm1Friction.slpWithin0p1Pct, bm1Friction.checks, 'BM1 with friction: pressure term equals CAESAR SLP everywhere');
assert.ok(bm1Friction.others.within1Pct >= BM1_AS_RUN.othersWithin1 && bm1Friction.others.within5Pct >= 18
  && bm1Friction.others.maxPct <= BM1_AS_RUN.othersMax, 'BM1 with friction: sustained stress tolerance');
assert.ok(bm1Friction.bends.checks === 12 && bm1Friction.bends.within5Pct >= BM1_AS_RUN.bendsWithin5
  && bm1Friction.bends.maxPct <= BM1_AS_RUN.bendsMax, 'BM1 with friction: bends');
// What is left at the bends is the edition's sustained index. LFEA's bend
// index is B31J's I = i (2.66 / 2.21) whatever the edition; CAESAR's 2018 run
// uses I = max(0.75 i, 1) (its printed 1.99 / 1.66; its BENDING_STRESS column
// is i M / Z). With that index put on LFEA's own published stress terms, every
// BM1 end lands within 1.03% of CAESAR.
const bm1At2018Index = sustainedAtIndex(bm1AsRun, bm1AsRunCaesar, (index) => Math.max(0.75 * index, 1));
console.log(JSON.stringify({ name: 'BM1 as CAESAR ran it, at the 2018 sustained index', ...bm1At2018Index }));
assert.ok(bm1At2018Index.checks === 30 && bm1At2018Index.within1Pct >= BM1_AS_RUN.at2018Within1
  && bm1At2018Index.maxPct <= BM1_AS_RUN.at2018Max, "BM1 at CAESAR's 2018 sustained index");

const bm4 = compare('BM4', runtimeFor(inputXmlPreFlight('benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml')),
  caesarXmlSustained('benchmarks/LFEA/BM4/Output_BM4.xml', 'CASE 17 (SUS)', 'CASE 19'));
// Re-measured 2026-11-26 with one-way supports solved by active-set iteration
// (SUS lifts 20090 and 21470, as CAESAR does): within 1% 55 -> 56, within 5%
// 103 -> 102, worst 29.7% unchanged. The one row that crossed 5% is
// 20030-20090 J (1.3% -> 5.5%), next to the lifted-off 20090.
// Re-measured 2026-11-26 with gapped supports, friction not yet applied:
// within 1% 56 -> 57, within 5% 102 -> 99, worst 29.7% unchanged. With its
// gaps open (as in CAESAR) and no friction, the sustained pipe slides where
// CAESAR CASE 17 holds it by friction, so three more rows near sliding
// supports cross 5%.
// Re-measured 2026-11-26 with reducer and tee elements checked (B31J
// factors, LFEA_PRACTICAL_B31_FITTINGS): 116 -> 128 W+P checks; the 10 new
// tee-element ends CAESAR reports add 1 within 1% and 8 within 5%. Element
// 20150-20160 has no CAESAR row (CAESAR splits it at 20161). The worst 29.7%
// is the reducer 22000-22010 J: the BM4 InputXML export carries no reducer
// record, so LFEA checks that element as plain 168.3 mm pipe; BM4_L below
// shows the same end at 0.9% once CAESAR's reducer record is present.
// Re-measured 2026-11-26 with weldolet run ends at the B31.3 Table D300
// welded-on fitting SIF (labelled LFEA default): within 1% 58 -> 62, within
// 5% 107 -> 109, worst 29.7% unchanged.
// Re-measured 2026-11-28 with weldolet run ends on the CAESAR-fitted default
// (index sqrt(i), torsion included; exact against BM4_L below): within 1%
// 70 -> 69, within 5% 113. The crossing row is 21800-21850 I (1.10% ->
// 1.22% high): the factor is CAESAR's, the moment carries BM4's friction.
// Re-measured 2026-11-28 with welding-tee legs mapped in-plane to local my
// (the solved B31J tee frame) and CAESAR's split nodes paired
// (lfea-caesar-end-key.mjs): 20150-20160 now compares against CAESAR's
// 20150-20161 / 20161-20160 rows, 126 -> 128 checks, within 5% 113 -> 115.
// Re-measured 2026-12-03 with BM4's four unrecorded reducers inferred from
// their size change and solved as ten cylinders: pressure term 124 -> 127,
// within 5% 115 -> 118, worst 29.7% -> 20.2% (20220-20230 J, the one reducer
// end whose own wall, CAESAR's 12.7 mm, the InputXML does not carry; it checks
// at the 15.09 mm bend's). Within 1% stays 69: CASE 17 carries friction.
// Against the friction-free CASE 19 the same run has 127 of 128 within 5%
// (scripts/lfea-inputxml-reducer-inference-check.mjs).
// Re-measured 2026-12-04 with support friction solved (on by default, as in
// CASE 17): within 1% 69 -> 104, within 5% 118 -> 122, worst 20.2% -> 19.5%
// (still 20220-20230 J, the reducer wall the InputXML does not carry). Raised.
// 2026-12-09, axial sign at I ends (codePointSectionAction; friction puts
// axial force in the pipe): within 1% 104 -> 125, within 5% 122 -> 127. Raised.
assert.equal(bm4.others.checks, 128);
assert.deepEqual(bm4.unmapped.filter((key) => !synthetic(key)), []);
assert.ok(bm4.others.slpWithin0p1Pct >= 127, 'BM4 pressure term equals CAESAR SLP except at 20220-20230 J (reducer wall not in the InputXML)');
assert.ok(bm4.others.within1Pct >= 125 && bm4.others.within5Pct >= 127 && bm4.others.maxPct <= 19.5, 'BM4 sustained stress tolerance');
// BM4 bends (2026-11-28): 44 ends at CAESAR nodes (the 20295 bend's lead
// start and 21429 station on CAESAR's split rows), SIFs equal to CAESAR's
// (B31.3-2022 output), 27 within 5%, worst 13.1%; CAESAR CASE 17 holds the
// line by friction, which LFEA does not apply yet (BM4_L below is friction-free).
assert.equal(bm4.bends.slpWithin0p1Pct, bm4.bends.checks);
// Recorded worsening 2026-12-03, 13.1% -> 13.2%, with the inferred reducers:
// against the friction-free CASE 19 the BM4 bends are unchanged (41 within 1%,
// all 44 within 5%, worst 1.7%), so the 0.1 point is CASE 17's friction.
// Re-measured 2026-12-04 with support friction solved: within 5% 27 -> 44 (all),
// worst 13.2% -> 1.8%, within 1% 13 -> 39. CASE 17's friction was the gap. Raised.
// 2026-12-09: the tee-classified bend 20690-20700 is an arc in the InputXML too
// (it was a chord): 44 -> 50 ends, within 1% 39 -> 47, all within 5%, worst 1.8%.
// Then the axial sign at I ends: all 50 within 1%, worst 0.7%; arc chords on
// the arc's own axes (lfea-arc-tangent-actions.js): worst 0.6%.
assert.ok(bm4.bends.checks === 50 && bm4.bends.within1Pct === 50 && bm4.bends.maxPct <= 0.6, 'BM4 bends');

if (existsSync(BM4L_ACCDB)) {
  const MDBReaderModule = await import('mdb-reader');
  const MDBReader = MDBReaderModule.default ?? MDBReaderModule;
  const reader = new MDBReader(readFileSync(BM4L_ACCDB));
  const tables = Object.fromEntries(ACCDB_MODEL_TABLES.map((name) => [name, { rows: reader.getTable(name).getData() }]));
  const session = createLinearPipingAccdbSession(tables, { fileName: 'BM4_L.ACCDB', requestedCaseIds: ['IXP-W', 'IXP-WP'] });
  const preFlight = authorized(prepareLinearPipingAccdbPreFlight(session.intake, session.sourceBundle));
  const caesar = new Map(reader.getTable('OUTPUT_COMPONENT_STRESSES').getData()
    .filter((row) => Number(row.LCASE_NUM) === 6) // CASE 6 (SUS) W+P1, friction-free
    .map((row) => [`${Math.round(row.FROM_NODE)}-${Math.round(row.TO_NODE)}`, {
      codeI: row.CODE_STRESSF / 1e3, codeJ: row.CODE_STRESST / 1e3, slpI: row.SLPF / 1e3, slpJ: row.SLPT / 1e3,
      sifI: row.SIFINF, sifJ: row.SIFINT, sifOutI: row.SIFOUTF, sifOutJ: row.SIFOUTT,
    }]));
  // CASE 6 is friction-free: support friction off.
  const bm4l = compare('BM4_L', runtimeFor(preFlight, { supportFriction: false }), caesar);
  // Measured 2026-11-26. Straight pipe: 96 ends, 88 within 1%, all within 5%,
  // worst 3.4%. Reducers and tees: 32 ends, 18 within 1%, all within 5%, worst
  // 4.7% (a weldolet run end, CAESAR SIF 1.527, unity here). Pressure term
  // equals CAESAR SLP at every end, the reducer small ends included.
  // Re-measured 2026-11-26 with weldolet run ends at the B31.3 Table D300
  // welded-on fitting SIF: within 1% 106 -> 112 (fittings 18 -> 24), worst
  // 4.7% -> 3.6%.
  // Re-measured 2026-11-26 with ACCDB restraint code 3 read as two-way Y (the
  // ACCDB's own RESTRAINT_TYPES table) instead of +Y: CAESAR holds 20090 down
  // in CASE 6 where LFEA had lifted it off. Within 1% 112 -> 122 (fittings
  // 24 -> 30), worst 3.6% -> 2.0%.
  // Re-measured 2026-11-28 with bends checked: the tee-kind bend chords
  // (2 bends whose source element is a tee) join the fittings, 32 -> 38;
  // all within 5%, 35 within 1%.
  // Re-measured 2026-11-28 with welding-tee legs mapped in-plane to local my
  // and CAESAR's split nodes paired: the tee branches 20150-20160 (CAESAR
  // 20150-20161-20160) and 20295-21430 (CAESAR 20295-20296-21429) join,
  // 134 -> 138 others (fittings 38 -> 42), within 1% 127 -> 129, worst 2.0% ->
  // 2.1% (20295-20296 I, the branch end at the tee, 2.1% high).
  assert.equal(bm4l.others.checks, 138);
  assert.deepEqual(bm4l.unmapped.filter((key) => !synthetic(key)), [],
    'BM4_L: every end has a CAESAR row, besides synthetic arc nodes');
  assert.equal(bm4l.slpWithin0p1Pct, bm4l.checks, 'BM4_L pressure term equals CAESAR SLP everywhere');
  // Re-measured 2026-12-03 with ten-cylinder reducers in production and tee
  // branch code points at the centreline junction: within 1% 129, all within
  // 5%, worst 2.1% -> 3.7%. The worst is now reducer 22100-22110 I, 3.7% high:
  // its moments match CAESAR's, its SIF does not (LFEA's labelled r2/L2
  // defaults, 11.7% above CAESAR's undisclosed default; see the expansion
  // comparison, where each reducer's stress ratio equals its SIF ratio). The
  // branch end 20295-20296 I goes 1.8% -> 2.4% at the centreline, where its
  // expansion stress goes from 7.9% low to 0.4%. Recorded in
  // docs/PRACTICAL_ANALYSIS_POLICY.md.
  // 2026-12-09, axial sign at I ends (codePointSectionAction): within 1%
  // 129 -> 135, worst 3.7% -> 2.8%. Raised.
  assert.ok(bm4l.others.within1Pct >= 135 && bm4l.others.within5Pct === 138 && bm4l.others.maxPct <= 2.8, 'BM4_L sustained stress tolerance');
  assert.equal(bm4l.fittings.checks, 42);
  assert.equal(bm4l.fittings.within5Pct, 42, 'BM4_L: every reducer, tee and weldolet end within 5% of CAESAR');
  // Bends (2026-11-28), friction-free CASE 6: 40 ends at CAESAR nodes, 39
  // within 1%, worst 1.1%. 2026-12-09, the axial sign at I ends and arc chords
  // on the arc's own axes: all 40 within 1%, worst 0.7%.
  assert.ok(bm4l.bends.checks === 40 && bm4l.bends.within1Pct === 40 && bm4l.bends.maxPct <= 0.7, 'BM4_L bends');

  // Factors against CAESAR's own SIFs. Welding-tee run ends reproduce CAESAR's
  // sustained indices; reducers use CAESAR's ALPHA where given and the
  // labelled LFEA defaults for r2 and L2 (CAESAR left them 0): -10%..+12%.
  const found = lfeaB31EndFittings(preFlight);
  const structural = preFlight.preparation.structuralPreparation;
  const sifAt = (elementId, end) => {
    const binding = structural.segmentBindings.find((row) => row.elementId === elementId);
    return caesar.get(`${binding.startNodeId}-${binding.endNodeId}`)[`sif${end}`];
  };
  let teeRunEnds = 0;
  let teeBranchEnds = 0;
  let reducerEnds = 0;
  let weldoletEnds = 0;
  let twoLegTeeEnds = 0;
  const caesarEndKey = createCaesarEndKey(preFlight, new Set(caesar.keys()));
  for (const [key, fitting] of found.fittings) {
    const [elementId, end] = key.split(':');
    const binding = structural.segmentBindings.find((row) => row.elementId === elementId);
    if (fitting.kind === 'WELDING_TEE') {
      // Tee legs are solved in the B31J tee frame (y on the tee-plane
      // normal): in-plane is local my. In- and out-of-plane indices are
      // CAESAR's, run and branch ends alike (CAESAR's split rows for branches).
      assert.equal(fitting.stressFactorSet.momentDirectionMapping.inPlaneField, 'my', `${key}: tee in-plane is local my`);
      const mapped = caesarEndKey(binding, end);
      const row = caesar.get(mapped.key);
      const { inPlaneBending, outOfPlaneBending } = fitting.stressFactorSet.sustainedIndices;
      assert.ok(Math.abs(inPlaneBending.value / row[`sif${mapped.end}`] - 1) < 0.005, `${key} tee in-plane index ${inPlaneBending.value} vs CAESAR ${row[`sif${mapped.end}`]}`);
      assert.ok(Math.abs(outOfPlaneBending.value / row[`sifOut${mapped.end}`] - 1) < 0.005, `${key} tee out-of-plane index ${outOfPlaneBending.value} vs CAESAR ${row[`sifOut${mapped.end}`]}`);
      if (fitting.note.endsWith('branch')) teeBranchEnds += 1; else teeRunEnds += 1;
      continue;
    }
    // Bend factors are held to CAESAR's in scripts/lfea-bend-caesar-sif-check.mjs.
    if (fitting.kind === 'BEND' || !caesar.has(`${binding.startNodeId}-${binding.endNodeId}`)) continue;
    if (fitting.kind === 'TWO_LEG_TEE') {
      // The welding tee at 20700 with no branch modelled: CAESAR's sustained index there is 1.
      twoLegTeeEnds += 1;
      const { inPlaneBending, outOfPlaneBending } = fitting.stressFactorSet.sustainedIndices;
      assert.ok(inPlaneBending.value === 1 && outOfPlaneBending.value === 1 && sifAt(elementId, end) === 1, `${key} two-leg tee index 1, as CAESAR's`);
      continue;
    }
    const sustained = fitting.stressFactorSet.sustainedIndices;
    const larger = Math.max(sustained.inPlaneBending.value, sustained.outOfPlaneBending.value);
    const ratio = larger / sifAt(elementId, end);
    if (fitting.kind === 'WELDOLET') {
      // CAESAR's B31J weldolet run indices (1.518, 1.527) via the CAESAR-fitted
      // default: exact. Table D300 was 1.2-2.4% lower, unity 34-35% lower.
      weldoletEnds += 1;
      assert.ok(Math.abs(ratio - 1) < 1e-5, `${key} weldolet index ${larger} vs CAESAR ${sifAt(elementId, end)}`);
    } else {
      reducerEnds += 1;
      assert.ok(ratio > 0.88 && ratio < 1.13, `${key} reducer SIF ${larger} vs CAESAR ${sifAt(elementId, end)}`);
    }
  }
  assert.equal(teeRunEnds, 4, 'BM4_L welding-tee run ends compared with CAESAR');
  assert.equal(teeBranchEnds, 2, 'BM4_L welding-tee branch ends compared with CAESAR (its split rows 20161-20160, 20295-20296)');
  assert.equal(reducerEnds, 8, 'BM4_L reducer ends compared with CAESAR');
  assert.equal(weldoletEnds, 8, 'BM4_L weldolet run ends compared with CAESAR (4 weldolets, branch not modelled)');
  // 2026-12-09: the two-leg tee at 20700 takes CAESAR's SIF (LFEA_TWO_LEG_TEE_DEFAULT); no fitting end is left at unity.
  assert.equal(twoLegTeeEnds, 1, 'BM4_L: the straight end at the two-leg welding tee 20700');
  assert.deepEqual([...found.unsupported.values()], [], 'BM4_L: no fitting end left at unity');
} else {
  console.log(JSON.stringify({ name: 'BM4_L', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: BM4L_ACCDB }));
}
console.log('LFEA B31 sustained vs CAESAR comparison PASS');
