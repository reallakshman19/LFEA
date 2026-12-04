import { convertCaesarValue } from '../fea-benchmarks/caesar-accdb-units.js';

/**
 * Every rule for turning a value a source file keeps in its own units into
 * solver SI, in one named place (formerly restraint-spring-rate.js).
 *
 * Two traps have shipped here, and both were invisible in results: the model
 * still solved, still balanced and still reported reactions consistent with
 * its own wrong input.
 *
 *   - A spring rate used raw: a rate given in N/mm reached the solver as N/m,
 *     a support 1000 times softer than the engineer asked for.
 *   - A raw ACCDB length read as metres: an ACCDB bundle declares 'm' because
 *     its node coordinates are converted, but its child features' raw
 *     attributes stay in the file's own unit. A 3 mm guide gap became 3 m.
 *
 * The rule: a raw child-feature value is converted with a factor from this
 * module, never with the bundle's lengthUnit and never with an inline number.
 * An unresolved factor is null, never 1, so a caller refuses rather than
 * silently treating the value as SI.
 */
const LENGTH_SCALES = Object.freeze({ m: 1, mm: 1e-3, cm: 1e-2, in: 0.0254, ft: 0.3048 });

/** N/m in one lbf/in, CAESAR's internal stiffness unit: what a file's stiffness FACTOR is relative to. */
export const LBF_PER_INCH_IN_N_PER_M = 4.4482216152605 / 0.0254;

export function declaredLengthToSiFactor(lengthUnit) {
  return LENGTH_SCALES[lengthUnit] ?? null;
}

/**
 * Metres per unit of a source bundle's raw child-feature lengths (a restraint
 * GAP, a reducer's DIAMETER2), or null when unresolved. An InputXML bundle
 * writes them in its one declared unit. An ACCDB bundle declares 'm' because
 * its node coordinates are converted, but its raw attributes stay in the
 * file's own unit: the bundle's rawToSi.length (resolved from INPUT_UNITS,
 * label or the file's own factor), else its declared label ("mm.").
 */
export function sourceRawLengthToSiFactor(sourceBundle) {
  const units = sourceBundle?.unitSystem;
  if (units?.rawToSi) return finiteOrNull(units.rawToSi.length);
  const raw = typeof units?.declared?.length === 'string' ? units.declared.length : units?.lengthUnit;
  return declaredLengthToSiFactor(String(raw ?? '').replace(/\.$/u, '').toLowerCase());
}

/**
 * N/m per unit of a source bundle's raw restraint STIFFNESS or hanger
 * SPRING_RATE, or null when unresolved.
 *
 * CAESAR states spring rates in the file's own translational-stiffness unit
 * (ACCDB INPUT_UNITS.TRANS, InputXML <TRANS_STIFF>), which is not the file's
 * force over its length: BM1, BM4 and BM4_L write lengths in mm and stiffness
 * in N/cm. An ACCDB bundle carries the resolved factor as
 * rawToSi.translationalStiffness; an InputXML bundle as its geometry summary's
 * inputXmlStiffnessToSiFactor.
 */
export function sourceRawStiffnessToSiFactor(sourceBundle) {
  const rawToSi = sourceBundle?.unitSystem?.rawToSi;
  if (rawToSi) return finiteOrNull(rawToSi.translationalStiffness);
  return finiteOrNull(sourceBundle?.geometry?.summary?.inputXmlStiffnessToSiFactor);
}

/** N per unit of a source bundle's raw forces (a hanger COLD_LOAD), or null. */
export function sourceRawForceToSiFactor(sourceBundle) {
  const units = sourceBundle?.unitSystem;
  if (units?.rawToSi) return finiteOrNull(units.rawToSi.force);
  return finiteOrNull(units?.force?.scale);
}

/**
 * N/m per unit of a stiffness label CAESAR writes ("N./mm.", "N. / cm.",
 * "lb./in.", "kN/m"), or null when either half is not a unit this tool knows.
 */
export function stiffnessLabelToSiFactor(label) {
  const parts = String(label ?? '').split('/');
  if (parts.length !== 2) return null;
  try {
    return convertCaesarValue(1, parts[0], 'FORCE').value / convertCaesarValue(1, parts[1], 'LENGTH').value;
  } catch {
    return null;
  }
}

/**
 * Force-per-length to N/m, or null when the file's units cannot resolve it.
 * The fallback for an InputXML file with no <TRANS_STIFF> (labelled
 * LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT); a CAESAR export always has one.
 */
export function springRateToSiFactor(forceDeclaration, lengthUnit) {
  if (!forceDeclaration || !Number.isFinite(forceDeclaration.scale)) return null;
  const lengthScale = declaredLengthToSiFactor(lengthUnit);
  if (!lengthScale) return null;
  return forceDeclaration.scale / lengthScale;
}

/** The labelled default for a stiffness unit read as the file's force over its length. */
export const LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT = 'LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT';

/**
 * That default's label where it is used: one pre-flight finding (ADVISORY)
 * naming the restraints and hangers whose declared rate an InputXML file with
 * <UNITS> but no <TRANS_STIFF> has read as force over length. None otherwise,
 * and never for an ACCDB, whose INPUT_UNITS always carries TRANS.
 */
export function stiffnessUnitDefaultDiagnostics(sourceBundle) {
  const units = sourceBundle?.unitSystem;
  if (!units || units.rawToSi || units.declared !== true || units.translationalStiffness) return [];
  const springs = [];
  for (const element of sourceBundle.elementRecords ?? []) {
    for (const feature of element.childFeatures ?? []) {
      const kind = String(feature.kind ?? '').toUpperCase();
      const names = kind === 'HANGER' ? ['SPRING_RATE'] : kind === 'RESTRAINT' ? ['STIFF', 'STIFFNESS', 'K'] : [];
      if (names.some((name) => Number(feature.rawAttributes?.[name]) > 0)) springs.push(String(feature.sourceFeatureId));
    }
  }
  if (springs.length === 0) return [];
  return [{
    severity: 'WARNING',
    disposition: 'ADVISORY',
    code: LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT,
    sourceFeatureIds: springs,
    message: `${springs.length} declared spring rate(s) read as the file's force over its length, because the file has no <TRANS_STIFF>. CAESAR states rates in that unit, which need not be force over length (N/cm with lengths in mm). NOT ENGINEER-REVIEWED.`,
    data: { labelledDefault: LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT, review: 'NOT ENGINEER-REVIEWED (spring rate unit read as force over length)' },
  }];
}

/**
 * Keep the declared rate, converted rate and conversion state distinct. An
 * unresolved file unit never means "already SI"; only the usable value is
 * withheld so a caller can refuse rather than silently changing the support.
 */
export function resolveSpringRate(declared, toSiFactor) {
  const positive = Number.isFinite(declared) && declared > 0;
  const resolvable = Number.isFinite(toSiFactor);
  return {
    stiffnessDeclared: positive ? Number(declared) : null,
    stiffnessValue: positive && resolvable ? Number(declared) * toSiFactor : null,
    stiffnessUnitsResolvable: resolvable,
  };
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
