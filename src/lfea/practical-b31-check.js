import { semanticHash } from '../core/shared-piping-model/canonical-json.js';
import {
  DISPLACEMENT_RANGE_EQ17_AXIAL_TORSION_RULE, sealCodeProfile, sealEditionDataset,
} from '../core/linear-fea-b31-code-engine/index.js';
import {
  buildB31ExpansionCheck, buildB31OccasionalCheck, buildB31SustainedCheck, listB31SustainedCandidates,
} from './native-b31-authoring.js';
import {
  LFEA_NATIVE_B31_SEISMIC_BASE_ROLES, LFEA_NATIVE_B31_SEISMIC_CASE_ROLES,
} from './native-b31-occasional-check.js';
import { LFEA_PRACTICAL_FITTING_SOURCE, lfeaB31EndFittings, lfeaFittingSummary } from './practical-b31-fittings.js';

/**
 * Practical analysis (docs/PRACTICAL_ANALYSIS_POLICY.md): the B31.3 SUSTAINED
 * check runs from two numbers the user types (Sc, Sh in MPa) instead of a
 * pasted, pre-sealed code profile and edition dataset. ASME allowable tables
 * are licensed, so LFEA never supplies them; CAESAR InputXML models normally
 * leave them unset (-1.0101). Every value carries LFEA_USER_ALLOWABLE_SOURCE.
 */
export const LFEA_USER_ALLOWABLE_SOURCE = 'LFEA_USER_ENTERED_ALLOWABLES';
export const LFEA_B31_PRACTICAL_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA user allowables)';
export const LFEA_B31_REFERENCE_COLD_TEMPERATURE_K = 294.26; // 70 °F, the B31.3 Sc reference temperature
const MPA = 1e6;

/** Build a B31 authority input, or throw with a plain message. */
export function deriveLfeaB31AuthorityInput(preFlight, { scMpa, shMpa }, { weightOnly = false, caseIds = null } = {}) {
  const sc = positive(scMpa, 'Sc');
  const sh = positive(shMpa, 'Sh');
  const structural = preFlight?.preparation?.structuralPreparation;
  if (!structural) throw practicalError('LFEA_B31_PRACTICAL_MODEL_REQUIRED', 'Import a model before running the code check.');
  const candidates = listB31SustainedCandidates(preFlight)
    .filter((row) => !weightOnly || row.caseRole === 'WEIGHT_BASE')
    .filter((row) => !caseIds || caseIds.includes(row.caseId));
  if (!candidates.length) {
    throw practicalError('LFEA_B31_PRACTICAL_NO_CANDIDATES', 'The model has no straight-pipe, reducer or tee elements in a weight case to check.');
  }
  // One edition dataset per authority: check the material with the most candidates.
  const materialOf = (elementId) => {
    const binding = structural.segmentBindings.find((row) => row.elementId === elementId);
    return structural.materialResolutions.find((row) => row.semanticHash === binding?.materialResolutionSemanticHash);
  };
  const byMaterial = new Map();
  for (const row of candidates) {
    const material = materialOf(row.elementId);
    if (!material) continue;
    const key = material.materialState.materialId;
    if (!byMaterial.has(key)) byMaterial.set(key, { material, rows: [] });
    byMaterial.get(key).rows.push(row);
  }
  const [materialId, chosen] = [...byMaterial].sort((a, b) => b[1].rows.length - a[1].rows.length)[0];
  const hot = chosen.material.materialState.evaluationTemperature;
  const declared = (value, what) => ({ value, source: `${LFEA_USER_ALLOWABLE_SOURCE}: ${what}` });
  const allowablePoints = hot > LFEA_B31_REFERENCE_COLD_TEMPERATURE_K
    ? [
      { absoluteTemperature: LFEA_B31_REFERENCE_COLD_TEMPERATURE_K, allowableStress: declared(sc * MPA, 'Sc') },
      { absoluteTemperature: hot, allowableStress: declared(sh * MPA, 'Sh') },
    ]
    : [{ absoluteTemperature: hot, allowableStress: declared(sh * MPA, 'Sh') }];
  const codeProfile = sealCodeProfile({
    schema: 'fea-b31-code-profile/v1',
    profileId: 'LINEAR-B31-CODE-PROFILE-R1',
    codeProfileId: 'LFEA-PRACTICAL-B31-3-SUSTAINED',
    scope: 'METALLIC_PROCESS_PIPING_B31_3',
    editionStandard: 'ASME_B31_3_2024',
    flexibilitySource: 'ASME_B31J_2023',
    temperatureInterpolationPolicy: 'LINEAR_BRACKET_INTERPOLATION_V1',
    // Range stress per B31.3 (2016+) Eq. (17), with Sa and 2 St, as CAESAR (measured on BM4_L CASE 14).
    displacementRangeCombinationRuleId: DISPLACEMENT_RANGE_EQ17_AXIAL_TORSION_RULE,
    // B31.3 para. 302.3.6(a): SL + occasional stress <= k Sh (owner decision D2, 2026-12-06).
    occasionalDurationFactors: [{
      occasionalCategoryId: LFEA_SEISMIC_OCCASIONAL_CATEGORY,
      durationFactor: { value: LFEA_OCCASIONAL_FACTOR, source: LFEA_OCCASIONAL_FACTOR_SOURCE },
    }],
    liberalAllowableUse: false,
    liberalAllowableUpliftFactor: null,
    semanticHash: '',
  });
  const editionDataset = sealEditionDataset({
    schema: 'fea-b31-edition-dataset/v1',
    datasetId: `LFEA-PRACTICAL-${materialId}`,
    sourceIdentity: {
      standard: LFEA_USER_ALLOWABLE_SOURCE,
      edition: 'USER-ENTERED',
      sourceRevision: `Sc=${sc}MPa;Sh=${sh}MPa`,
      sourceSemanticHash: semanticHash({ materialId, sc, sh, hot }),
    },
    materialId,
    allowablePoints,
    displacementRangeCoefficients: {
      coldWeight: declared(1.25, 'B31.3 Eq. (1a) SA = f (1.25 Sc + 0.25 Sh): Sc weight'),
      hotWeight: declared(0.25, 'B31.3 Eq. (1a) SA = f (1.25 Sc + 0.25 Sh): Sh weight'),
      cycleReductionFactor: declared(1, LFEA_EXPANSION_CYCLE_FACTOR_SOURCE),
    },
    weldJointFactor: declared(1, 'W = 1 assumed'),
    semanticHash: '',
  });
  const found = lfeaB31EndFittings(preFlight);
  const checks = chosen.rows.map((row) => buildB31SustainedCheck({
    preFlight, elementId: row.elementId, end: row.end, caseId: row.caseId,
    checkId: `B31-SUS-${row.elementId}-${row.end}-${row.caseId}`,
    fitting: found.fittings.get(`${row.elementId}:${row.end}`) ?? null,
  }));
  const checked = new Set(chosen.rows.map((row) => `${row.elementId}:${row.end}`));
  const fittings = lfeaFittingSummary({
    fittings: new Map([...found.fittings].filter(([key]) => checked.has(key))),
    unsupported: new Map([...found.unsupported].filter(([key]) => checked.has(key))),
    edition: found.edition,
  });
  return {
    input: {
      parentSourceBundleSemanticHash: preFlight.preparation.sourceBundleSemanticHash,
      parentModelSemanticHash: preFlight.preparation.modelSemanticHash,
      codeProfile, editionDataset, checks,
    },
    materialId,
    fittings,
    skippedMaterialCount: byMaterial.size - 1,
    skippedCheckCount: candidates.length - checks.length,
  };
}

/**
 * Stage, accept and publish the practical code check for the current run.
 * Returns a short status line. Throws only for bad Sc/Sh or no model, so the
 * Code tab can show the message; it never touches Results.
 */
export function runLfeaPracticalB31Check(runtime, allowables) {
  const preFlight = runtime.sourceController.getPreFlight();
  const caseIds = (runtime.executionAuthority.getState()?.execution?.caseExecutions ?? []).map((row) => row.caseId);
  if (!caseIds.length) throw practicalError('LFEA_B31_PRACTICAL_RUN_REQUIRED', 'Run the analysis first, then run the code check.');
  deriveLfeaB31AuthorityInput(preFlight, allowables, { weightOnly: true }); // validates Sc/Sh and model
  runtime.practicalB31Allowables = { scMpa: Number(allowables.scMpa), shMpa: Number(allowables.shMpa) };
  const derived = deriveLfeaB31AuthorityInput(preFlight, allowables, { caseIds });
  const expansion = deriveLfeaB31ExpansionChecks(preFlight, derived, caseIds);
  const occasional = deriveLfeaB31OccasionalChecks(preFlight, derived, caseIds);
  const extra = [...expansion.checks, ...occasional.checks];
  publishPractical(runtime, extra.length
    ? { ...derived, input: { ...derived.input, checks: [...derived.input.checks, ...extra] } }
    : derived, allowables, occasional);
  return statusLine(derived, expansion, occasional);
}

/**
 * Occasional (seismic): each operating combination with uniform loads minus
 * its friction-free twin, added to the SL of the sustained case the SUS
 * checks use (CAESAR's OCC = SUS + (CASE 13 - CASE 10), ABS), against k Sh.
 */
export const LFEA_SEISMIC_OCCASIONAL_CATEGORY = 'LFEA_SEISMIC_UNIFORM_G';
export const LFEA_OCCASIONAL_FACTOR = 1.33;
export const LFEA_OCCASIONAL_FACTOR_SOURCE = 'NOT ENGINEER-REVIEWED (LFEA default D2: k = 1.33, B31.3 para. 302.3.6(a))';

export function deriveLfeaB31OccasionalChecks(preFlight, derived, caseIds) {
  const roles = new Map(preFlight.preparation.physicalPreparation.physicalCases.map((row) => [row.caseId, row.caseRole]));
  const sustainedCaseId = SUSTAINED_PREFERENCE.find((id) => caseIds.includes(id)) ?? null;
  const toCaseIds = caseIds.filter((id) => LFEA_NATIVE_B31_SEISMIC_CASE_ROLES.includes(roles.get(id)));
  const fromCaseId = caseIds.find((id) => LFEA_NATIVE_B31_SEISMIC_BASE_ROLES.includes(roles.get(id))) ?? null;
  if (!sustainedCaseId || !fromCaseId || !toCaseIds.length) {
    return { checks: [], sustainedCaseId, fromCaseId, toCaseIds };
  }
  const found = lfeaB31EndFittings(preFlight);
  const sustained = derived.input.checks.filter((check) => check.actionSource.caseId === sustainedCaseId);
  const checks = toCaseIds.flatMap((toCaseId) => sustained.map((check) => buildB31OccasionalCheck({
    preFlight, elementId: check.elementId, end: check.end, sustainedCaseId, fromCaseId, toCaseId,
    checkId: `B31-OCC-${check.elementId}-${check.end}-${toCaseId}`,
    fitting: found.fittings.get(`${check.elementId}:${check.end}`) ?? null,
    occasionalCategoryId: LFEA_SEISMIC_OCCASIONAL_CATEGORY,
  })));
  return { checks, sustainedCaseId, fromCaseId, toCaseIds };
}

/** Expansion range: the operating case minus the sustained case the SUS checks used. */
export const LFEA_EXPANSION_CYCLE_FACTOR_SOURCE = 'NOT ENGINEER-REVIEWED (LFEA default: f = 1, 7000 cycles or fewer)';
const SUSTAINED_PREFERENCE = Object.freeze(['IXP-WP', 'IXP-W']);
// One range per operating temperature in the run (T1, then CAESAR's T2 and
// T3), each from the same sustained case; the Code tab names the governing one.
const OPERATING_PREFERENCES = Object.freeze([
  Object.freeze(['IXP-WPT', 'IXP-WT']),
  Object.freeze(['IXP-WPT2', 'IXP-WT2']),
  Object.freeze(['IXP-WPT3', 'IXP-WT3']),
]);

export function deriveLfeaB31ExpansionChecks(preFlight, derived, caseIds) {
  const fromCaseId = SUSTAINED_PREFERENCE.find((id) => caseIds.includes(id)) ?? null;
  const toCaseIds = OPERATING_PREFERENCES
    .map((ids) => ids.find((id) => caseIds.includes(id)) ?? null)
    .filter((id) => id !== null);
  const toCaseId = toCaseIds[0] ?? null;
  if (!fromCaseId || !toCaseId) return { checks: [], fromCaseId, toCaseId, toCaseIds };
  const found = lfeaB31EndFittings(preFlight);
  const hot = derived.input.editionDataset.allowablePoints.at(-1).absoluteTemperature;
  const coldTemperature = {
    value: Math.min(LFEA_B31_REFERENCE_COLD_TEMPERATURE_K, hot),
    source: 'LFEA_B31_REFERENCE_COLD_TEMPERATURE: 70 F, the B31.3 Sc reference',
  };
  const sustained = derived.input.checks.filter((check) => check.actionSource.caseId === fromCaseId);
  const checks = toCaseIds.flatMap((operatingCaseId) => sustained.map((check) => buildB31ExpansionCheck({
    preFlight, elementId: check.elementId, end: check.end, fromCaseId, toCaseId: operatingCaseId,
    checkId: `B31-EXP-${check.elementId}-${check.end}-${operatingCaseId}-${fromCaseId}`,
    fitting: found.fittings.get(`${check.elementId}:${check.end}`) ?? null,
    coldTemperature,
  })));
  return { checks, fromCaseId, toCaseId, toCaseIds };
}

function publishPractical(runtime, derived, allowables, occasional) {
  const staged = runtime.stageNativeB31Authority(derived.input);
  runtime.authorizeNativeB31Authority({
    reviewerIdentity: LFEA_B31_PRACTICAL_REVIEWER,
    reason: `Practical run: Sc ${allowables.scMpa} MPa, Sh ${allowables.shMpa} MPa entered by user; W = 1; `
      + `factor basis ${editionText(derived.fittings)}; unity stress factors on straight pipe; ${fittingText(derived.fittings) || 'no reducer or tee ends'}; sustained wall less corrosion allowance; `
      + `expansion SE = sqrt((|Sa| + Sb)^2 + (2 St)^2) on the nominal section, allowable f (1.25 Sc + 0.25 Sh) with ${LFEA_EXPANSION_CYCLE_FACTOR_SOURCE}`
      + `${occasional.checks.length ? `; ${occasionalText(occasional)}` : ''}.`,
    acceptedAuthoritySemanticHash: staged.authority.semanticHash,
  });
  return runtime.publishNativeB31Application();
}

function occasionalText(occasional) {
  return `occasional SL(${occasional.sustainedCaseId}) + |seismic increment| (each of ${occasional.toCaseIds.length} uniform-load case(s) `
    + `minus ${occasional.fromCaseId}, without friction) on the sustained section, allowable k Sh, k = ${LFEA_OCCASIONAL_FACTOR} (${LFEA_OCCASIONAL_FACTOR_SOURCE})`;
}

function statusLine(derived, expansion, occasional) {
  const skipped = derived.skippedMaterialCount
    ? ` ${derived.skippedCheckCount} check(s) on ${derived.skippedMaterialCount} other material(s) not run (one material per check set).`
    : '';
  const exp = expansion.checks.length
    ? ` B31.3 expansion check: ${expansion.checks.length} check(s), ${expansion.toCaseIds.join(', ')} minus ${expansion.fromCaseId}, allowable f (1.25 Sc + 0.25 Sh), f = 1 (LFEA default)${expansion.toCaseIds.length > 1 ? '; the Code tab names the governing range' : ''}.`
    : ' No expansion check: it needs an operating (temperature) case and a sustained case in the run.';
  const occ = occasional.checks.length
    ? ` B31.3 occasional check: ${occasional.checks.length} check(s), ${occasionalText(occasional)}.`
    : occasional.toCaseIds.length
      ? ` No occasional check: it needs ${occasional.fromCaseId ? 'a sustained case' : 'W+P1+T1 (no friction)'} in the run with the uniform-load cases.`
      : '';
  return `B31.3 sustained check published: ${derived.input.checks.length} check(s), material ${derived.materialId}. `
    + `Allowables entered by user. Factor basis: ${editionText(derived.fittings)}. `
    + `${fittingText(derived.fittings) ? `${fittingText(derived.fittings)}. ` : ''}NOT ENGINEER-REVIEWED.${exp}${occ}${skipped}`;
}

/** The run's B31.3 edition and sustained rule (practical-b31-edition-factors.js). */
function editionText(fittings) {
  return fittings.edition?.label ?? 'B31.3-2022 + B31J 2017';
}

/** "B31J SIFs at N reducer end(s) and M tee end(s) (LFEA_PRACTICAL_B31_FITTINGS); K fitting end(s) at unity". */
function fittingText(fittings) {
  if (!fittings.reducerEnds && !fittings.teeEnds && !fittings.weldoletEnds && !fittings.bendEnds && !fittings.twoLegTeeEnds
    && !fittings.unityFittingEnds) return '';
  // The edition's family (B31J, or Appendix D, where reducers keep B31J's as a labelled default).
  const family = fittings.edition?.family ?? 'B31J';
  const reducerDefault = fittings.edition?.reducerDefault ?? null;
  const head = reducerDefault
    ? `B31J SIFs at ${fittings.reducerEnds} reducer end(s) (${reducerDefault.sourceId}) and ${family} SIFs at ${fittings.teeEnds} welding-tee end(s)`
    : `${family} SIFs at ${fittings.reducerEnds} reducer end(s) and ${fittings.teeEnds} welding-tee end(s)`;
  const bends = fittings.bendEnds ? `; ${family} bend SIFs at ${fittings.bendEnds} bend end(s), pressure-corrected` : '';
  const weldolets = fittings.weldoletEnds
    ? `; CAESAR-fitted SIFs at ${fittings.weldoletEnds} weldolet run end(s), LFEA default (LFEA_DEFAULT_WELDOLET_CAESAR_BACKCALC), no B31J weldolet equations` : '';
  const twoLeg = fittings.twoLegTeeEnds
    ? `; CAESAR's expansion SIF at ${fittings.twoLegTeeEnds} end(s) at or into a welding tee with no branch modelled, LFEA default (LFEA_DEFAULT_TWO_LEG_TEE_CAESAR)` : '';
  const unity = fittings.unityFittingEnds ? `; ${fittings.unityFittingEnds} fitting end(s) not covered, unity factors` : '';
  return `${head} (${LFEA_PRACTICAL_FITTING_SOURCE})${bends}${weldolets}${twoLeg}${unity}`;
}

/** After each Run: repeat the code check if the user has already entered Sc/Sh. */
export function rerunLfeaPracticalB31Check(runtime) {
  if (!runtime.practicalB31Allowables) return null;
  try { return runLfeaPracticalB31Check(runtime, runtime.practicalB31Allowables); }
  catch { return null; }
}

function positive(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw practicalError('LFEA_B31_PRACTICAL_ALLOWABLE_INVALID', `${name} must be a positive number in MPa.`);
  }
  return number;
}

function practicalError(code, message) {
  const error = new TypeError(message);
  error.code = code;
  return error;
}
