/**
 * Strict CAESAR-to-SI scalar conversion used by ACCDB reference normalization.
 * Unsupported dimensions or unit labels raise errors; no inferred-unit fallback is permitted.
 */
const LENGTH_UNITS = Object.freeze({
  M: Object.freeze({ factor: 1, unit: 'm' }),
  MM: Object.freeze({ factor: 1e-3, unit: 'm' }),
  CM: Object.freeze({ factor: 1e-2, unit: 'm' }),
  IN: Object.freeze({ factor: 0.0254, unit: 'm' }),
  INCH: Object.freeze({ factor: 0.0254, unit: 'm' }),
  FT: Object.freeze({ factor: 0.3048, unit: 'm' }),
});

const ROTATION_UNITS = Object.freeze({
  RAD: Object.freeze({ factor: 1, unit: 'rad' }),
  DEG: Object.freeze({ factor: Math.PI / 180, unit: 'rad' }),
});

const FORCE_UNITS = Object.freeze({
  N: Object.freeze({ factor: 1, unit: 'N' }),
  KN: Object.freeze({ factor: 1e3, unit: 'N' }),
  LB: Object.freeze({ factor: 4.4482216152605, unit: 'N' }),
  LBF: Object.freeze({ factor: 4.4482216152605, unit: 'N' }),
  KIP: Object.freeze({ factor: 4448.2216152605, unit: 'N' }),
  KIPS: Object.freeze({ factor: 4448.2216152605, unit: 'N' }),
  // CAESAR's metric (MKS) unit files write kilogram-force as "kg.", in the
  // force column only; a mass column never reaches this table.
  KG: Object.freeze({ factor: 9.80665, unit: 'N' }),
  KGF: Object.freeze({ factor: 9.80665, unit: 'N' }),
});

const MOMENT_UNITS = Object.freeze({
  'N.M': Object.freeze({ factor: 1, unit: 'N*m' }),
  'N-M': Object.freeze({ factor: 1, unit: 'N*m' }),
  'KN.M': Object.freeze({ factor: 1e3, unit: 'N*m' }),
  'KN-M': Object.freeze({ factor: 1e3, unit: 'N*m' }),
  'N.MM': Object.freeze({ factor: 1e-3, unit: 'N*m' }),
  'KG.M': Object.freeze({ factor: 9.80665, unit: 'N*m' }),
  'KGF.M': Object.freeze({ factor: 9.80665, unit: 'N*m' }),
  'LB.IN': Object.freeze({ factor: 0.1129848290276167, unit: 'N*m' }),
  'IN.LB': Object.freeze({ factor: 0.1129848290276167, unit: 'N*m' }),
  'LBF.IN': Object.freeze({ factor: 0.1129848290276167, unit: 'N*m' }),
  // 1.3558179483314003 is the exact double for 4.4482216152605 N/lbf x
  // 0.3048 m/ft. The decimal 1.3558179483314004 names the same double but
  // claims a final digit the format cannot hold, so the value actually
  // used is what is written.
  'LB.FT': Object.freeze({ factor: 1.3558179483314003, unit: 'N*m' }),
  'FT.LB': Object.freeze({ factor: 1.3558179483314003, unit: 'N*m' }),
  'LBF.FT': Object.freeze({ factor: 1.3558179483314003, unit: 'N*m' }),
  'KIP.FT': Object.freeze({ factor: 1355.8179483314004, unit: 'N*m' }),
});

const STRESS_UNITS = Object.freeze({
  PA: Object.freeze({ factor: 1, unit: 'Pa' }),
  KPA: Object.freeze({ factor: 1e3, unit: 'Pa' }),
  MPA: Object.freeze({ factor: 1e6, unit: 'Pa' }),
  BAR: Object.freeze({ factor: 1e5, unit: 'Pa' }),
  'KG/SQCM': Object.freeze({ factor: 98066.5, unit: 'Pa' }),
  PSI: Object.freeze({ factor: 6894.757293168, unit: 'Pa' }),
  KSI: Object.freeze({ factor: 6894757.293168, unit: 'Pa' }),
});

/**
 * Density labels CAESAR actually writes, keyed by the normalized token rather
 * than by one literal spelling: real exports write the same unit both
 * slash-separated ("kg. / cu.cm.", BM1/BM2/BM3) and dot-separated
 * ("kg.cu.cm.", BM4), and keying on a single spelling made every BM4-style
 * export fail conversion on PDENS/IDENS/FDENS. Mirrors the density registry
 * and label folding already used by the InputXML adapter
 * (inputxml-unit-system.js) so both source formats accept the same labels.
 * Only confirmed units are declared; anything else still fails closed rather
 * than converting with a guessed factor.
 */
const DENSITY_UNITS = Object.freeze({
  'KG/CUCM': Object.freeze({ factor: 1e6, unit: 'kg/m^3' }),
  'KG/M3': Object.freeze({ factor: 1, unit: 'kg/m^3' }),
  'LB/CUIN': Object.freeze({ factor: 27679.9047102, unit: 'kg/m^3' }),
  'LB/CUFT': Object.freeze({ factor: 16.018463373960138, unit: 'kg/m^3' }),
  'G/CUCM': Object.freeze({ factor: 1e3, unit: 'kg/m^3' }),
});

const UNIT_MAPS = Object.freeze({
  LENGTH: LENGTH_UNITS,
  ROTATION: ROTATION_UNITS,
  FORCE: FORCE_UNITS,
  MOMENT: MOMENT_UNITS,
  STRESS: STRESS_UNITS,
  DENSITY: DENSITY_UNITS,
});

/** Convert a finite CAESAR scalar to the benchmark SI row contract. */
export function convertCaesarValue(rawValue, rawUnit, dimension) {
  const value = Number(rawValue);
  if (!Number.isFinite(value)) throw new TypeError(`CAESAR ${dimension} value must be finite.`);
  const unitMap = UNIT_MAPS[String(dimension).toUpperCase()];
  if (!unitMap) throw new TypeError(`Unsupported CAESAR unit dimension ${dimension}.`);
  const token = normalizeCaesarUnitToken(rawUnit);
  const conversion = unitMap[token];
  if (!conversion) throw new TypeError(`Unsupported CAESAR ${dimension} unit ${String(rawUnit)}.`);
  return Object.freeze({ value: value * conversion.factor, unit: conversion.unit });
}

/** Convert an explicit installation-temperature profile value to Kelvin. */
export function temperatureToKelvin(rawValue, rawUnit) {
  const value = Number(rawValue);
  if (!Number.isFinite(value)) throw new TypeError('Installation temperature must be finite.');
  const token = normalizeCaesarUnitToken(rawUnit);
  if (token === 'K') return value;
  if (token === 'C' || token === 'DEGC') return value + 273.15;
  if (token === 'F' || token === 'DEGF') return (value - 32) * 5 / 9 + 273.15;
  throw new TypeError(`Unsupported installation temperature unit ${String(rawUnit)}.`);
}

export function normalizeCaesarUnitToken(rawUnit) {
  const compact = String(rawUnit ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/gu, '')
    .replace(/·/gu, '.')
    .replace(/\.+$/gu, '')
    // Real CAESAR ACCDB exports label bar pressure as the plural "bars"; the
    // stress/pressure table only declares the singular BAR. Matches the
    // equivalent fold already applied to InputXML's own unit labels
    // (inputxml-unit-system.js), so both adapters accept the same real-world
    // label variant rather than one silently rejecting it.
    .replace(/\bBARS\b/u, 'BAR')
    // Compound density labels fold to the canonical DENSITY_UNITS key. The
    // separator between the mass and volume parts is optional because CAESAR
    // writes both "kg. / cu.cm." and "kg.cu.cm."; whitespace and any trailing
    // dot are already gone by this point. No other dimension's label can match
    // these patterns, so folding them here is safe for every dimension.
    .replace(/^KG\.?[/.]?CU\.?CM$/u, 'KG/CUCM')
    .replace(/^KG\.?[/.]?M\^?3$/u, 'KG/M3')
    .replace(/^KG\.?[/.]?CU\.?M$/u, 'KG/M3')
    .replace(/^LBS?\.?[/.]?CU\.?IN$/u, 'LB/CUIN')
    .replace(/^LBS?\.?[/.]?CU\.?FT$/u, 'LB/CUFT')
    .replace(/^G\.?[/.]?CU\.?CM$/u, 'G/CUCM')
    // Stress and pressure written as force per area, the way CAESAR's own
    // unit files spell them: "lb./sq.in.", "N./sq.mm.", "kg./sq.cm.".
    .replace(/^LBS?\.?[/.]?SQ\.?IN$/u, 'PSI')
    .replace(/^N\.?[/.]?SQ\.?MM$/u, 'MPA')
    .replace(/^N\.?[/.]?SQ\.?M$/u, 'PA')
    .replace(/^KGF?\.?[/.]?SQ\.?CM$/u, 'KG/SQCM');
  if (!compact) throw new TypeError('CAESAR unit is required.');
  return compact;
}
