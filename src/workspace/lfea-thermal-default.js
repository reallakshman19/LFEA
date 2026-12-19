import { meanCoefficientAt } from '../core/linear-piping-analysis-consumer/inputxml-thermal-default.js';

/**
 * Practical-analysis thermal default for carbon steel, back-calculated from
 * CAESAR II's own output for the benchmarks that have it
 * (scripts/lfea-caesar-thermal-strain-backcalc.mjs): the strain CAESAR applied
 * from 21 C, at each operating temperature a benchmark runs at. Stored as the
 * mean coefficient from 21 C and read off linearly in temperature between
 * those points, and along the end slopes beyond them. Back-calculated on A106
 * Grade B (106, the benchmarks' material); used for every CAESAR carbon steel
 * below, since B31.3 Table C-1 gives carbon steels one expansion row (since
 * 2026-12-03; before, A106 B and A334 Gr 6 only, and an A516 vessel shell had
 * no thermal load at all). NOT ENGINEER-REVIEWED; the CAESAR material database
 * will replace it.
 */
export const LFEA_THERMAL_DEFAULT_SOURCE = 'LFEA_DEFAULT_THERMAL_CAESAR_BACKCALC';

const INSTALLATION_C = 21;

/** [operating C, CAESAR strain from 21 C, benchmark]: the back-calculated points. */
export const LFEA_CAESAR_THERMAL_STRAIN_POINTS = Object.freeze([
  Object.freeze([82, 0.000729305491549891, 'BM1 (1 span)']),
  Object.freeze([120, 0.00121096700947, 'BM4_L (54-span record; 44 spans here, median 0.0012109669)']),
  Object.freeze([325, 0.00406767413087655, 'BM4 (54 spans, 34 within 1e-6)']),
]);

const CURVE = Object.freeze(LFEA_CAESAR_THERMAL_STRAIN_POINTS.map(([celsius, strain]) =>
  Object.freeze([celsius + 273.15, strain / (celsius - INSTALLATION_C)])));

/**
 * CAESAR material numbers of plain carbon and C-Mn steels, named as in
 * src/master-data/PCF_MAT_MAP.txt (CAESAR's own numbering). Alloy, nickel,
 * stainless and API 5LU grades are not here: they keep no default.
 */
export const LFEA_CARBON_STEEL_MATERIALS = Object.freeze({
  101: 'A53-A', 102: 'A53-B', 103: 'A105', 104: 'A106-A', 105: 'A106-C', 106: 'A106-B',
  107: 'A135-A', 108: 'A135-B', 109: 'A181-60', 110: 'A181-70', 150: 'A285-A', 151: 'A285-B', 152: 'A285-C',
  174: 'A333-1', 177: 'A333-6', 303: 'API-5L-A', 304: 'API-5L-A25', 305: 'API-5L-B', 306: 'API-5L-X65',
  307: 'API-5L-X70', 308: 'API-5L-X80', 321: 'A234-WPC', 322: 'API-5L-X60', 323: 'API-5L-X46',
  330: 'API-5L-X42', 331: 'API-5L-X52', 332: 'API-5L-X56', 354: 'A671-C55', 355: 'A671-CC60', 356: 'A671-CC80',
  357: 'A672-B60', 358: 'A672-C60', 359: 'A524-GR1', 360: 'A334-6', 364: 'A671-CC65', 365: 'A671-CB65',
  366: 'A672-B65', 367: 'A672-C65', 368: 'A671-CC70', 369: 'A671-CB70', 370: 'A672-B70', 371: 'A672-C70',
  372: 'A671-CD70', 380: 'A516-55', 381: 'A516-60', 382: 'A516-65', 383: 'A516-70', 502: 'A234-WPB',
});

export const LFEA_THERMAL_DEFAULT_BASIS = Object.freeze({
  sourceId: LFEA_THERMAL_DEFAULT_SOURCE,
  // Unchanged for 106 and 360; the list of carbon steels grew (2026-12-03).
  sourceRevision: '2',
  installationTemperature: INSTALLATION_C + 273.15,
  meanCoefficientCurveByMaterial: Object.freeze(Object.fromEntries(Object.keys(LFEA_CARBON_STEEL_MATERIALS).map((number) => [number, CURVE]))),
});

/**
 * An explicitly selected job profile is bound to the original ACCDB bytes.
 * Its curves replace the assumed defaults; omitted materials are not filled
 * in from the benchmark-derived default table.
 */
export function parseLfeaAccdbThermalProfile(json, sourceSha256) {
  const raw = JSON.parse(json);
  const nonempty = (value) => typeof value === 'string' && value.trim() !== '';
  if (!/^[a-f0-9]{64}$/u.test(sourceSha256 ?? '') || raw?.sourceSha256 !== sourceSha256
    || raw.schema !== 'lfea-accdb-thermal-profile/v1') {
    throw new TypeError('Thermal profile must identify the SHA-256 of the open ACCDB.');
  }
  const curves = raw.meanCoefficientCurveByMaterial;
  if (!nonempty(raw.sourceId) || !nonempty(raw.sourceRevision)
    || !Number.isFinite(raw.installationTemperature) || raw.installationTemperature <= 0
    || !curves || typeof curves !== 'object' || Array.isArray(curves) || Object.keys(curves).length === 0) {
    throw new TypeError('Supply a source ID, revision, installation temperature (K) and material curves.');
  }
  const accepted = Object.entries(curves).map(([material, curve]) => {
    if (!/^[1-9][0-9]*$/u.test(material) || !Array.isArray(curve) || curve.length === 0
      || !curve.every((point, index) => Array.isArray(point) && point.length === 2
        && Number.isFinite(point[0]) && point[0] > 0
        && Number.isFinite(point[1]) && point[1] > 0
        && (index === 0 || point[0] > curve[index - 1][0]))) {
      throw new TypeError(`Invalid material ${material} curve: use ascending [temperature K, mean coefficient 1/K] pairs.`);
    }
    return [material, Object.freeze(curve.map((point) => Object.freeze([...point])))];
  });
  return Object.freeze({
    sourceId: raw.sourceId.trim(),
    sourceRevision: raw.sourceRevision.trim(),
    installationTemperature: raw.installationTemperature,
    meanCoefficientCurveByMaterial: Object.freeze(Object.fromEntries(accepted)),
  });
}

/** The default's mean coefficient (from 21 C) at an operating temperature in K. */
export function lfeaThermalDefaultCoefficient(temperatureK) {
  return meanCoefficientAt(CURVE, temperatureK);
}

/** One line for the Source tab: which thermal basis the pre-flight used. */
export function lfeaThermalBasisLabel(preFlight) {
  const bindings = preFlight?.preparation?.sourcePreparation?.loadBindings ?? [];
  const thermal = bindings.map((row) => row.thermal).filter((row) => row?.active);
  if (thermal.length === 0) return null;
  const defaulted = thermal.filter((row) => row.installationTemperature === LFEA_THERMAL_DEFAULT_BASIS.installationTemperature
    && row.coefficientPerKelvin === lfeaThermalDefaultCoefficient(row.operatingTemperature));
  const unresolved = thermal.filter((row) => row.status !== 'RESOLVED').length;
  const rest = thermal.length - defaulted.length - unresolved;
  const parts = [];
  if (defaulted.length > 0) {
    const temperatures = [...new Set(defaulted.map((row) => +(row.operatingTemperature - 273.15).toFixed(1)))].sort((a, b) => a - b);
    const outside = temperatures.filter((t) => t < LFEA_CAESAR_THERMAL_STRAIN_POINTS[0][0] || t > LFEA_CAESAR_THERMAL_STRAIN_POINTS.at(-1)[0]);
    parts.push(`${defaulted.length} heated element(s) on the LFEA default (${LFEA_THERMAL_DEFAULT_SOURCE}): carbon-steel strain `
      + `back-calculated from CAESAR output at ${LFEA_CAESAR_THERMAL_STRAIN_POINTS.map(([t]) => t).join(', ')} C, from 21 C, `
      + `at T1 ${temperatures.join(', ')} C${outside.length ? ` (${outside.join(', ')} C extrapolated)` : ''}; NOT ENGINEER-REVIEWED`);
  }
  if (rest > 0) parts.push(`${rest} on a model or material authority`);
  // No T1 case is built unless every element has a coefficient
  // (inputxml-linear-physical-cases.js), so this stops the expansion check.
  if (unresolved > 0) parts.push(`${unresolved} with no thermal coefficient for their material, so no T1 case is built`);
  return parts.join('; ');
}
