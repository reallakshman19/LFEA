import { resolveB31FactorEditionProfile } from '../core/linear-fea-b31-factor-calculator/index.js';

/**
 * The B31.3 edition the practical code check takes its fitting factors from
 * (step 1 of docs/NEXT-3-STEPS-2026-12-10.md).
 *
 * The run already carries the user's choice: the sealed bend-factor authority
 * that the Source tab's edition control makes (lfea-bend-factor-authority-
 * control.js), and its tee twin. The bend flexibility comes from the same
 * authority, so the stiffness and the code check cannot disagree. Neither
 * CAESAR export states the edition, so that choice is the only source.
 *
 * - Bends and three-leg welding tees take the chosen edition's expansion SIFs
 *   and sustained indices from the factor calculator: B31J's I = i under
 *   B31.3-2020/2022 (B31J 2017) and 2024 (B31J 2023, with its D/T
 *   correction), max(0.75 i, 1) under B31.3-2018 Appendix D (para 320.2).
 * - Reducers: Appendix D's Table D300 reducer is unity. No CAESAR run in hand
 *   shows what CAESAR does under 2018 with a reducer (BM1's 20-30 is inferred
 *   by LFEA, CAESAR has none), so under Appendix D a reducer keeps the B31J
 *   2017 factors, the conservative choice: LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D.
 * - Weldolets (CAESAR-fitted) and two-leg welding tees (CAESAR's rule) do not
 *   depend on the edition.
 *
 * A model with no bend and no three-leg welding tee carries neither authority;
 * there the edition changes no factor, and the label says so.
 */
export const LFEA_PRACTICAL_DEFAULT_EDITION = 'B31_3_2022_B31J_2017';
export const LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D = Object.freeze({
  sourceId: 'LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D',
  editionProfileId: 'B31_3_2022_B31J_2017',
  reviewer: 'NOT ENGINEER-REVIEWED',
  label: 'LFEA default: B31J 2017 reducer factors under B31.3-2018 Appendix D, whose Table D300 reducer is unity '
    + '(the conservative choice; no CAESAR 2018 run with a reducer in hand), NOT ENGINEER-REVIEWED',
});

const EDITION_LABELS = Object.freeze({
  B31_3_2018_APPENDIX_D: 'B31.3-2018 Appendix D',
  B31_3_2020_B31J_2017: 'B31.3-2020 + B31J 2017',
  B31_3_2022_B31J_2017: 'B31.3-2022 + B31J 2017',
  B31_3_2024_B31J_2023: 'B31.3-2024 + B31J 2023',
});
const SUSTAINED_RULE_LABELS = Object.freeze({
  B31_3_2018_320_2_DEFAULT: 'sustained index max(0.75 i, 1) (para 320.2)',
  B31J_2017_GENERAL_NOTE_D: 'sustained indices from B31J 2017 Table 1-1, I = i at bends and reducers',
  B31J_2023_GENERAL_NOTE_D: 'sustained indices from B31J 2023 Table 1-1 with its D/T correction',
});

/** "sustained index max(0.75 i, 1) (para 320.2)" and the like, for an edition profile id. */
export function lfeaEditionSustainedRuleText(editionProfileId) {
  const { sustainedRule } = resolveB31FactorEditionProfile(editionProfileId);
  return SUSTAINED_RULE_LABELS[sustainedRule] ?? sustainedRule;
}

/**
 * { editionProfileId, reducerProfileId, reducerDefault, family, sourceId, governs, label }
 * for a pre-flight. `family` is 'B31J' or 'Appendix D' (the status line's words).
 */
export function lfeaPracticalFittingEdition(preFlight) {
  const stiffness = preFlight?.preparation?.stiffnessPreflight ?? null;
  const authority = stiffness?.bendFactorAuthority ?? stiffness?.branchFactorAuthority ?? null;
  const editionProfileId = authority?.editionProfileId ?? LFEA_PRACTICAL_DEFAULT_EDITION;
  const profile = resolveB31FactorEditionProfile(editionProfileId);
  const appendixD = profile.factorStandard !== 'ASME_B31J';
  const name = `${EDITION_LABELS[editionProfileId] ?? editionProfileId}, ${lfeaEditionSustainedRuleText(editionProfileId)}`;
  return Object.freeze({
    editionProfileId,
    reducerProfileId: appendixD ? LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D.editionProfileId : editionProfileId,
    reducerDefault: appendixD ? LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D : null,
    family: appendixD ? 'Appendix D' : 'B31J',
    sourceId: authority?.sourceEvidence?.sourceId ?? null,
    // False when the model has no bend and no three-leg welding tee: no factor depends on the edition.
    governs: authority !== null,
    label: authority === null
      ? `${name} (no bend or three-leg welding tee in the model, so the edition changes no factor)`
      : name,
  });
}
