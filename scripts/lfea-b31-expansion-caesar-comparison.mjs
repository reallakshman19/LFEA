#!/usr/bin/env node
/**
 * B31.3 expansion (displacement stress range) check vs CAESAR II, BM4_L
 * CASE 14 (EXP) L14 = L5 - L6, friction-free.
 *
 * LFEA's practical check takes IXP-WPT minus IXP-WP at every straight-pipe,
 * reducer and tee end and evaluates B31.3 (2016+) Eq. (17),
 * SE = sqrt((|Sa| + Sb)^2 + (2 St)^2), on the nominal section against the
 * Eq. (1a) allowable f (1.25 Sc + 0.25 Sh). This script prepares BM4_L the
 * way scripts/lfea-production-caesar-parity-check.mjs does (CAESAR's
 * reconstructed 21 -> 120 C thermal strain, B31J 2017 bends with the
 * smooth-90 correction), so the comparison measures the code check, not the
 * app's thermal and bend defaults (see docs/PRACTICAL_ANALYSIS_POLICY.md).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { lfeaB31EndFittings } from '../src/lfea/practical-b31-fittings.js';
import { createCaesarEndKey } from './lfea-caesar-end-key.mjs';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLinearPipingAccdbSession, prepareLinearPipingAccdbPreFlight } from '../src/workspace/linear-piping-accdb-intake.js';
import { sealInputXmlProductionBendFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-bend-factor-authority.js';
import { sealInputXmlProductionBranchFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-branch-factor-authority.js';
import {
  INPUTXML_THERMAL_INTERVAL_AUTHORITY_SCHEMA,
  sealInputXmlThermalIntervalAuthority,
} from '../src/core/linear-piping-analysis-consumer/inputxml-thermal-authority.js';
import { computeInputXmlModelHealthSourceSemanticHash } from '../src/core/geometry/model-health/index.js';
import { semanticHash } from '../src/core/shared-piping-model/canonical-json.js';

const ACCDB = 'benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB';
const THERMAL = 'benchmarks/LFEA/CAESAR_ACCDB/m047-bm4l-t1-interval-authority.json';
const TABLES = ['INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS'];
const CASES = ['IXP-W', 'IXP-WP', 'IXP-WPT'];
const EDITION = 'B31_3_2022_B31J_2017';

if (!existsSync(ACCDB)) {
  console.log(JSON.stringify({ check: 'lfea-b31-expansion-caesar-comparison', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: ACCDB }));
  process.exit(0);
}
const MDBReaderModule = await import('mdb-reader');
const MDBReader = MDBReaderModule.default ?? MDBReaderModule;
const reader = new MDBReader(readFileSync(ACCDB));
const tables = Object.fromEntries(TABLES.map((name) => [name, { rows: reader.getTable(name).getData() }]));
const session = createLinearPipingAccdbSession(tables, { fileName: 'BM4_L.ACCDB', requestedCaseIds: CASES });
const record = JSON.parse(readFileSync(THERMAL, 'utf8'));
const prepared = prepareLinearPipingAccdbPreFlight(session.intake, session.sourceBundle, {
  bendFactorAuthority: sealInputXmlProductionBendFactorAuthority({
    authorityId: 'LFEA-EXP-COMPARISON-BEND', editionProfileId: EDITION, smooth90FlexibilityCorrection: true,
    sourceId: 'LFEA_EXPANSION_COMPARISON', sourceRevision: '1',
  }),
  branchFactorAuthority: sealInputXmlProductionBranchFactorAuthority({
    authorityId: 'LFEA-EXP-COMPARISON-BRANCH', editionProfileId: EDITION, sourceId: 'LFEA_EXPANSION_COMPARISON', sourceRevision: '1',
  }),
  preparationOptions: { authorityOptions: { thermalIntervalAuthority: sealInputXmlThermalIntervalAuthority({
    schema: INPUTXML_THERMAL_INTERVAL_AUTHORITY_SCHEMA,
    authorityId: `${record.schema}:${record.benchmarkId}`,
    modelId: 'IXP',
    sourceBundleSemanticHash: computeInputXmlModelHealthSourceSemanticHash(session.sourceBundle),
    materialNumber: session.sourceBundle.geometry.segments.find((row) => row.meta?.materialNumber != null).meta.materialNumber,
    installationTemperature: record.interval.installationTemperatureC + 273.15,
    operatingTemperature: record.interval.operatingTemperatureC + 273.15,
    coefficientPerKelvin: record.interval.meanAlphaPerK,
    sourceEvidence: { sourceId: THERMAL, sourceRevision: record.reconstruction.evidenceSourceCommit, sourceSemanticHash: semanticHash(record) },
    semanticHash: '',
  }) } },
});
const preFlight = authorizeLinearPipingInputXmlPreFlight(prepared, {
  approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'B31 expansion comparison.',
});
// L5 and L6 are friction-free, so LFEA's support friction is switched off (lfea-support-friction-setting.js).
const executionAuthority = createLfeaNativeExecutionAuthority({ supportFriction: false });
const executionState = executionAuthority.run(preFlight, { requestedCaseIds: CASES });
const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, executionState);
const b31 = createLfeaNativeB31PublicationAuthority();
const status = runLfeaPracticalB31Check({
  sourceController: { getPreFlight: () => preFlight },
  executionAuthority,
  stageNativeB31Authority: (input) => b31.stage(preFlight, input),
  authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
  publishNativeB31Application: () => b31.publish(preFlight, executionState, resultsState),
}, { scMpa: 137.9, shMpa: 137.9 });
assert.match(status, /B31\.3 expansion check: 296 check\(s\), IXP-WPT minus IXP-WP, allowable f \(1\.25 Sc \+ 0\.25 Sh\)/u);

const caesar = new Map(reader.getTable('OUTPUT_COMPONENT_STRESSES').getData()
  .filter((row) => Number(row.LCASE_NUM) === 14) // CASE 14 (EXP) L14 = L5 - L6
  .map((row) => [`${Math.round(row.FROM_NODE)}-${Math.round(row.TO_NODE)}`, row]));
const structural = preFlight.preparation.structuralPreparation;
const endFittings = lfeaB31EndFittings(preFlight).fittings;
const kinds = new Map([...endFittings].map(([key, row]) => [key, row.kind]));
const caesarEndKey = createCaesarEndKey(preFlight, new Set(caesar.keys()));
const rows = [];
for (const row of b31.getState().application.results.filter((entry) => entry.codeResult.category === 'DISPLACEMENT_STRESS_RANGE')) {
  const [, elementId, lfeaEnd] = row.checkId.match(/^B31-EXP-(.+)-([IJ])-IXP-WPT-IXP-WP$/u);
  const binding = structural.segmentBindings.find((entry) => entry.elementId === elementId);
  const mapped = caesarEndKey(binding, lfeaEnd);
  if (!mapped) continue;
  const reference = caesar.get(mapped.key);
  const { end } = mapped;
  const side = end === 'I' ? 'F' : 'T';
  rows.push({
    key: `${mapped.key} ${end}`,
    kind: kinds.get(`${elementId}:${lfeaEnd}`) ?? binding.componentKind,
    lfea: row.codeResult.calculatedStress / 1e6,
    caesar: reference[`CODE_STRESS${side}`] / 1e3,
    allowable: row.codeResult.allowableStress / 1e6,
    caesarAllowable: reference[`ALLOW_STRESS${side}`] / 1e3,
    // LFEA's displacement SIF over CAESAR's, where LFEA has a fitting factor set.
    sifRatio: (endFittings.get(`${elementId}:${lfeaEnd}`)?.stressFactorSet.displacementSifs.outOfPlaneBending.value
      ?? Number.NaN) / reference[`SIFIN${side}`],
  });
}
const rel = (a, b) => Math.abs(a - b) / b;
function measure(list) {
  const errors = list.map((row) => rel(row.lfea, row.caesar)).sort((a, b) => a - b);
  return {
    ends: list.length,
    within1Pct: errors.filter((e) => e <= 0.01).length,
    within5Pct: errors.filter((e) => e <= 0.05).length,
    medianPct: +(errors[errors.length >> 1] * 100).toFixed(2),
    maxPct: +(errors.at(-1) * 100).toFixed(1),
  };
}
// CAESAR values under 1 MPa are compared loosely: a literal % of almost nothing says little.
const compared = rows.filter((row) => row.caesar >= 1);
const byKind = Object.fromEntries([...new Set(compared.map((row) => row.kind))].sort()
  .map((kind) => [kind, measure(compared.filter((row) => row.kind === kind))]));
const summary = { name: 'BM4_L EXP (L14)', rows: rows.length, ...measure(compared), byKind };
console.log(JSON.stringify(summary));

// Measured 2026-11-26. Re-measured 2026-11-28 with bends checked: 46 more
// rows (bend ends at CAESAR's own nodes, src/lfea/practical-b31-fittings.js),
// 43 of them at 1 MPa or more. Re-measured 2026-11-28 with CAESAR's split nodes
// paired (lfea-caesar-end-key.mjs): the tee branches 20150-20161-20160 and
// 20295-20296 and the 20296-21429 bend station add 4 rows, 4 compared.
assert.equal(rows.length, 178, 'every W+P end CAESAR reports has an expansion row');
assert.ok(rows.every((row) => Math.abs(row.allowable - row.caesarAllowable) < 0.05),
  'the allowable equals CAESAR\'s f (1.25 Sc + 0.25 Sh) = 206.8 MPa at every end');
assert.ok(rows.filter((row) => row.caesar < 1).every((row) => Math.abs(row.lfea - row.caesar) < 0.1),
  'ends CAESAR puts under 1 MPa are within 0.1 MPa');
assert.equal(compared.length, 156);
// Re-measured 2026-11-28 with weldolet run ends on the CAESAR-fitted default
// (LFEA_DEFAULT_WELDOLET_CAESAR_BACKCALC): within 1% 53 -> 55, within 5%
// 86 -> 94, median 1.1% -> 0.87%. Then with bends checked (109 -> 152 ends):
// within 1% 74, within 5% 133, median 1.1%. Then with tee legs mapped in-plane
// to local my (the solved B31J tee frame) and split nodes paired (156 ends):
// within 5% 137.
// Re-measured 2026-12-03 with ten-cylinder reducers in production (pressure
// carried per cylinder) and tee-branch code points at the centreline junction:
// within 1% 74 -> 129, within 5% 137 -> 146, median 1.1% -> 0.14%. Straight
// pipe 77 of 77 within 1%, worst 0.6%.
// 2026-12-09, CAESAR's SIF at the two-leg welding tee 20700 (branch not
// modelled; LFEA_TWO_LEG_TEE_DEFAULT): within 1% 129 -> 131, within 5% 146 ->
// 148, median 0.14%, worst 36.3% -> 11.8% (a reducer).
// Then arc chords checked on the arc's own axes (lfea-arc-tangent-actions.js):
// within 1% 131 -> 148, within 5% 148 -> 150, median 0.12%.
assert.ok(summary.within1Pct >= 148 && summary.within5Pct >= 150 && summary.medianPct <= 0.12 && summary.maxPct <= 11.8,
  'BM4_L expansion stress tolerance');
assert.ok(byKind.STRAIGHT_PIPE.within1Pct === 77 && byKind.STRAIGHT_PIPE.within5Pct === 77
  && byKind.STRAIGHT_PIPE.medianPct <= 0.13 && byKind.STRAIGHT_PIPE.maxPct <= 0.6, 'straight pipe');
// Welding-tee ends, branches included since 2026-11-28: 6, all within 5%, worst
// 4.2% (20295-20296 I, the branch at 20295; 20.9% low when its in-plane
// moment was read from local mz, the structural axes, not the solved tee frame).
// 2026-12-03: 6 of 6 within 1%, worst 0.4%. The branch end 20295-20296 I is
// checked at the tee centreline (B31.3 Fig. 319.4.4B), not at the run surface
// where its rigid offset ends; at the surface it was 7.9% low.
assert.equal(byKind.WELDING_TEE.ends, 6);
assert.ok(byKind.WELDING_TEE.within1Pct === 6 && byKind.WELDING_TEE.maxPct <= 0.4, 'welding-tee ends within 1%');
// 2026-12-09: the end at the two-leg tee 20700 is its own kind (36.3% at unity,
// now 0.1%); the other 12 tee-element ends are all within 1%.
assert.ok(byKind.TEE.ends === 12 && byKind.TEE.within1Pct === 12 && byKind.TEE.maxPct <= 0.4, 'tee-element ends');
assert.ok(byKind.TWO_LEG_TEE.ends === 1 && byKind.TWO_LEG_TEE.within1Pct === 1, 'the straight end at the two-leg welding tee 20700');
// Bends: B31J SIFs with the declared-pressure correction, equal to CAESAR's
// (scripts/lfea-bend-caesar-sif-check.mjs); the leads' plain-pipe starts count here too. 39 of 43 within 5%. The worst
// (17%) was the bend 20690-20700 into the two-leg tee at 20700, where CAESAR
// uses 1.5737 in and out of plane.
// 43 -> 44 (2026-11-28): the 21429 station on CAESAR's split row 20296-21429 (2.0%);
// 40 within 5%, median 1.3%.
// 2026-12-03, ten-cylinder reducers: 41 within 5%, median 0.56%.
// 2026-12-09, the two-leg tee SIF on the bend into 20700: within 1% 26 -> 27,
// within 5% 41 -> 42, worst 17.2% -> 5.4%. The worst two are the two sides of
// that bend's mid station 20699 (-5.4%, +5.2%): LFEA resolves each chord end on
// the chord's own axis, half a chord angle off the arc tangent CAESAR uses.
// Since 2026-12-09 each arc chord end is checked on the arc's own axes there
// (src/lfea/lfea-arc-tangent-actions.js): all 44 within 1%, median 0.12%,
// worst 0.5%; 20699's two sides are CAESAR's.
assert.ok(byKind.BEND.ends === 44 && byKind.BEND.within1Pct === 44 && byKind.BEND.medianPct <= 0.12
  && byKind.BEND.maxPct <= 0.5, 'bend ends');
// Reducers. With ten-cylinder mechanics (2026-12-03) the reducer moments match
// CAESAR's, so what is left is the SIF alone: every end's stress ratio equals
// its SIF ratio to within 0.5%. The SIFs differ because CAESAR left ALPHA, R2
// and L2 at 0 and its own default rule is unpublished; LFEA's labelled defaults
// give -10.2% (20280) to +11.7% (22000, 22100). This raw tolerance was 4 within
// 5% and worst 7.1% on the uniform-section reducer, where wrong moments partly
// cancelled the SIF gap; recorded in docs/PRACTICAL_ANALYSIS_POLICY.md.
const reducerRows = compared.filter((row) => row.kind === 'REDUCER');
assert.equal(reducerRows.length, 8);
for (const row of reducerRows) {
  assert.ok(Math.abs(row.lfea / row.caesar / row.sifRatio - 1) <= 0.005,
    `${row.key}: stress ratio ${row.lfea / row.caesar} is not the SIF ratio ${row.sifRatio}`);
}
assert.ok(byKind.REDUCER.within5Pct >= 2 && byKind.REDUCER.maxPct <= 11.8, 'reducers (labelled alpha/r2/L2 defaults)');
// Weldolet run ends: CAESAR's own SIFs (2.31-2.33, torsion 2.93-2.97) via
// the fitted default. With Table D300 (about 1.5) they were 35-40% low.
assert.equal(byKind.WELDOLET.ends, 8);
// 2026-12-03, ten-cylinder reducers: all 8 within 1%, worst 0.2%.
assert.ok(byKind.WELDOLET.within1Pct === 8 && byKind.WELDOLET.maxPct <= 0.2 && byKind.WELDOLET.medianPct <= 0.02, 'weldolet run ends');
console.log('LFEA B31 expansion vs CAESAR comparison PASS');
