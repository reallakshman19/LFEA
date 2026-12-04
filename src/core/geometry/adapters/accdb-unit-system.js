import { convertCaesarValue, temperatureToKelvin } from '../../fea-benchmarks/caesar-accdb-units.js';
import { LBF_PER_INCH_IN_N_PER_M, stiffnessLabelToSiFactor } from '../../linear-piping-analysis-consumer/source-raw-units.js';

/**
 * The units an ACCDB model is written in, resolved once per model.
 *
 * INPUT_UNITS carries two statements of each unit: a label ("mm.", "KPa",
 * "lb./sq.in.") and a conversion factor (CLENGTH, CSTRESS, ...) giving how
 * many of the file's units make one of CAESAR's internal English units (inch,
 * lbf, in-lbf, psi, lb/cu.in). CAESAR itself converts with the factor; the
 * label is what it prints.
 *
 *   - A recognised label is used, exactly as before (caesar-accdb-units.js),
 *     so a model that read correctly reads bit-for-bit the same.
 *   - When the file also gives the factor, the two must agree to 0.1%. They
 *     come from the same CAESAR units file, so a disagreement means one of
 *     them was edited by hand and nothing says which: that is an error.
 *   - A label this tool does not know falls back to the file's own factor,
 *     as a labelled default (ACCDB_UNIT_FROM_FILE_CONVERSION_FACTOR_V1,
 *     NOT ENGINEER-REVIEWED). The factors are stored to about five
 *     significant figures, which is the precision the message states.
 *   - With neither, the dimension stays unconverted and the model stops, as
 *     before.
 *
 * Temperature is label-only: CTEMP is a scale without an offset, so it cannot
 * tell Celsius from Kelvin.
 */
export const ACCDB_UNIT_FACTOR_LABELLED_DEFAULT = 'ACCDB_UNIT_FROM_FILE_CONVERSION_FACTOR_V1';
const LABEL_FACTOR_TOLERANCE = 1e-3;
const SENTINEL = -1.01010000705719;
const SENTINEL_TOLERANCE = 0.001;

/** SI value of one CAESAR internal (English) unit, by dimension. */
const ENGLISH_UNIT_SI = Object.freeze({
  LENGTH: 0.0254,
  FORCE: 4.4482216152605,
  MOMENT: 0.1129848290276167,
  STRESS: 6894.757293168,
  DENSITY: 27679.9047102,
  TRANSLATIONAL_STIFFNESS: LBF_PER_INCH_IN_N_PER_M,
});

const DIMENSION_FIELDS = Object.freeze([
  Object.freeze({ key: 'length', label: 'LENGTH', factor: 'CLENGTH', dimension: 'LENGTH' }),
  Object.freeze({ key: 'force', label: 'FORCE', factor: 'CFORCE', dimension: 'FORCE' }),
  Object.freeze({ key: 'moment', label: 'MOMENT_IN', factor: 'CMOMENT_IN', dimension: 'MOMENT' }),
  Object.freeze({ key: 'stress', label: 'STRESS', factor: 'CSTRESS', dimension: 'STRESS' }),
  Object.freeze({ key: 'emodulus', label: 'EMODULUS', factor: 'CEMOD', dimension: 'STRESS' }),
  Object.freeze({ key: 'pressure', label: 'PRESSURE', factor: 'CPRESSURE', dimension: 'STRESS' }),
  Object.freeze({ key: 'pipeDensity', label: 'PIPE_DENSITY', factor: 'CPDENS', dimension: 'DENSITY' }),
  Object.freeze({ key: 'insulDensity', label: 'INSUL_DENSITY', factor: 'CIDENS', dimension: 'DENSITY' }),
  Object.freeze({ key: 'fluidDensity', label: 'FLUID_DENSITY', factor: 'CFDENS', dimension: 'DENSITY' }),
  // A restraint STIFFNESS is in this unit, not FORCE over LENGTH: BM4_L is mm and N but N/cm here.
  Object.freeze({ key: 'translationalStiffness', label: 'TRANS', factor: 'CTRANS', dimension: 'TRANSLATIONAL_STIFFNESS' }),
]);
const FIELD_BY_KEY = Object.freeze(Object.fromEntries(DIMENSION_FIELDS.map((field) => [field.key, field])));

/**
 * The model-wide unit system: one converter per dimension, each raising at
 * most one diagnostic for the whole model rather than one per element.
 */
export function resolveAccdbUnitSystem(unitsRows, diagnostics) {
  if (unitsRows.length !== 1) throw new TypeError(`INPUT_UNITS must declare exactly one row; found ${unitsRows.length}.`);
  const declared = unitsRows[0];
  const system = {
    declared: {
      length: declared.LENGTH, force: declared.FORCE, moment: declared.MOMENT_IN,
      stress: declared.STRESS, temp: declared.TEMP, pressure: declared.PRESSURE,
      emodulus: declared.EMODULUS, pipeDensity: declared.PIPE_DENSITY,
      insulDensity: declared.INSUL_DENSITY, fluidDensity: declared.FLUID_DENSITY,
    },
    temp: (rawValue) => temperatureToKelvin(rawValue, declared.TEMP),
  };
  for (const field of DIMENSION_FIELDS) {
    const scale = resolveAccdbUnitScale(declared, field.key);
    // Reported on first use, as before: a label nobody converts with (a
    // moment unit in a model with no applied moments) stops nothing.
    let reported = false;
    system[field.key] = (rawValue) => {
      if (!reported && scale.diagnostic) {
        reported = true;
        diagnostics.push(scale.diagnostic);
      }
      const value = Number(rawValue);
      if (scale.factor === null || !Number.isFinite(value)) return null;
      return value * scale.factor;
    };
  }
  return system;
}

/** Metres per file length unit, or null when the length unit cannot be resolved. */
export function accdbLengthToMetres(unitsRow) {
  return unitsRow ? resolveAccdbUnitScale(unitsRow, 'length').factor : null;
}

/**
 * SI per unit of the raw values an ACCDB keeps in the file's own units on its
 * child features (GAP, DIAMETER2, STIFFNESS, a hanger's COLD_LOAD), resolved
 * once, so no reader converts them with the 'm' its coordinates were
 * converted to (source-raw-units.js). Length and force report their
 * diagnostics through the adapter on first use. Stiffness has no adapter use,
 * so its diagnostic is returned here, and only for a model that declares a
 * rate: a label nobody converts with stops nothing.
 */
export function accdbRawUnitScales(unitsRow, { stiffnessDeclared = false } = {}) {
  const scale = (key) => (unitsRow ? resolveAccdbUnitScale(unitsRow, key) : { factor: null, diagnostic: null });
  const stiffness = scale('translationalStiffness');
  return {
    rawToSi: Object.freeze({
      length: scale('length').factor,
      force: scale('force').factor,
      translationalStiffness: stiffness.factor,
    }),
    diagnostics: stiffnessDeclared && stiffness.diagnostic ? [stiffness.diagnostic] : [],
  };
}

/**
 * SI factor for one dimension of an INPUT_UNITS row, with the diagnostic (if
 * any) its resolution raises. `basis` says which statement the factor came
 * from: the label, the file's own conversion factor, or neither.
 */
export function resolveAccdbUnitScale(unitsRow, key) {
  const field = FIELD_BY_KEY[key];
  if (!field) throw new TypeError(`Unknown ACCDB unit dimension key ${key}.`);
  const rawUnit = unitsRow[field.label];
  const fileFactor = fileConversionFactor(unitsRow[field.factor], field.dimension);
  let labelFactor = null;
  let labelError = null;
  try {
    labelFactor = labelToSi(rawUnit, field.dimension);
  } catch (error) {
    labelError = error instanceof Error ? error.message : String(error);
  }
  const data = { dimension: field.dimension, field: field.label, rawUnit, factorField: field.factor, fileConversionFactor: numberOrNull(unitsRow[field.factor]) };
  if (labelFactor !== null) {
    if (fileFactor !== null && Math.abs(labelFactor / fileFactor - 1) > LABEL_FACTOR_TOLERANCE) {
      return {
        factor: null,
        basis: null,
        diagnostic: diagnostic('error', 'ACCDB_UNIT_LABEL_FACTOR_DISAGREE',
          `INPUT_UNITS ${field.label} is labelled "${rawUnit}" (${labelFactor} SI per unit) but its own conversion factor ${field.factor} gives ${fileFactor}. One of them was changed by hand and nothing says which, so nothing in this dimension is converted.`,
          { ...data, labelFactor, fileFactor }),
      };
    }
    return { factor: labelFactor, basis: 'LABEL', diagnostic: null };
  }
  if (fileFactor !== null) {
    return {
      factor: fileFactor,
      basis: 'FILE_CONVERSION_FACTOR',
      diagnostic: diagnostic('warn', 'ACCDB_UNIT_FACTOR_FROM_FILE',
        `INPUT_UNITS ${field.label} "${rawUnit}" is not a unit label this tool knows. Converted with the file's own factor ${field.factor}: 1 "${rawUnit}" = ${fileFactor} SI, good to about five significant figures.`,
        { ...data, fileFactor, labelledDefault: ACCDB_UNIT_FACTOR_LABELLED_DEFAULT, review: 'NOT ENGINEER-REVIEWED (unit taken from the file\'s conversion factor, not its label)' }),
    };
  }
  return {
    factor: null,
    basis: null,
    diagnostic: diagnostic('error', 'ACCDB_UNIT_TOKEN_UNSUPPORTED', labelError, data),
  };
}

function labelToSi(rawUnit, dimension) {
  if (dimension !== 'TRANSLATIONAL_STIFFNESS') return convertCaesarValue(1, rawUnit, dimension).value;
  const factor = stiffnessLabelToSiFactor(rawUnit);
  if (factor === null) throw new TypeError(`Unsupported CAESAR stiffness unit ${String(rawUnit)}.`);
  return factor;
}

function fileConversionFactor(rawFactor, dimension) {
  const factor = numberOrNull(rawFactor);
  if (factor === null || !(factor > 0)) return null;
  return ENGLISH_UNIT_SI[dimension] / factor;
}

function diagnostic(severity, code, message, data) {
  // A labelled-default unit is a simplification to accept before the run;
  // pre-flight reads an adapter 'warn' with no disposition as PASS.
  return { severity, ...(severity === 'warn' ? { disposition: 'CONDITIONAL' } : {}), code, message, data };
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number - SENTINEL) < SENTINEL_TOLERANCE) return null;
  return number;
}
