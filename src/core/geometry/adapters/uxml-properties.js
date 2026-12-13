/**
 * Material and process data for a UXML component, with a labelled default
 * for each value the drawing does not give.
 *
 * The editor carries material, insulation and fluid as engineering fields
 * (MATERIAL, INSULATION-THICKNESS, INSULATION-DENSITY-KG-M3, FLUID-DENSITY-KG-M3,
 * FLUID-FILL-FRACTION, MATERIAL-DENSITY-KG-M3) and lets the user add any
 * other field. LFEA reads these added fields, in the UXML's own pressure and
 * temperature units unless the value names its unit ("1000 KPA", "120 C"):
 * LFEA-T1-C (or TEMPERATURE-1, the key the editor's info panel shows, T1,
 * TEMPERATURE, DESIGN-TEMPERATURE), LFEA-P1-KPA (or PRESSURE-1, P1, PRESSURE,
 * DESIGN-PRESSURE) and LFEA-CORROSION-MM. T2 and T3 (TEMPERATURE-2,
 * TEMPERATURE-3) and the hydrotest pressure (HYDRO-PRESSURE) give LFEA's
 * W+T2+P1, W+T3+P1 and WW+HP cases, as CAESAR builds them when P2 and P3 are
 * blank; LFEA reads no P2 or P3, so a drawing whose PRESSURE-2 or PRESSURE-3
 * differs from P1 stops at import rather than run at the wrong pressure.
 *
 * LFEA's thermal growth comes from carbon steel only (its InputXML thermal
 * authority holds A106 Grade B and A334 Grade 6), so a line in another
 * material stops at import with the reason; it is not analysed as carbon
 * steel.
 */
import { UxmlImportError } from './uxml-reader.js';

export const UXML_PROCESS_LABELLED_DEFAULT = 'LFEA_UXML_PROCESS_DEFAULTS';
export const UXML_MATERIAL_LABELLED_DEFAULT = 'LFEA_UXML_CARBON_STEEL_A106B';

/** CAESAR material 106, A106 Grade B, as BM1 carries it (modulus in kPa, density in kg/cm3). */
const CARBON_STEEL = Object.freeze({ number: 106, name: 'A106 Grade B', modulusKPa: 203395328, poisson: 0.292, densityKgCm3: 0.007833 });
const CARBON_STEEL_TEXT = /(A106|A53\b|API[\s-]*5L|A333|A334|A105|A234|A671|A672|A691|A524|A587|CARBON|^C\.?S\.?\b)/iu;
export const UXML_INSTALLATION_C = 21;
const INSTALLATION_C = UXML_INSTALLATION_C;
const DEFAULT_INSULATION_DENSITY_KG_M3 = 200;

const PRESSURE_TO_KPA = Object.freeze({ KPA: 1, KPAG: 1, PA: 0.001, MPA: 1000, MPAG: 1000, BAR: 100, BARG: 100, PSI: 6.894757, PSIG: 6.894757 });
/** Unit words a field value may carry ("120 C", "10 BARG"), to the field's own unit. */
const SUFFIX = Object.freeze({
  temperature: Object.freeze({ C: (v) => v, DEGC: (v) => v, F: (v) => (v - 32) * 5 / 9, DEGF: (v) => (v - 32) * 5 / 9 }),
  pressure: Object.freeze(Object.fromEntries(Object.entries(PRESSURE_TO_KPA).map(([unit, factor]) => [unit, (v) => v * factor]))),
  length: Object.freeze({ MM: (v) => v, CM: (v) => v * 10, M: (v) => v * 1000, IN: (v) => v * 25.4 }),
  density: Object.freeze({ 'KG/M3': (v) => v, 'KG/CM3': (v) => v * 1e6 }),
  fraction: Object.freeze({ '%': (v) => v / 100 }),
});
const VALUE_WITH_UNIT = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?)\s*([A-Z%/0-9°³]*)\s*$/iu;

/**
 * The first named field present, as a number in the field's own unit
 * (temperature °C, pressure kPa, length mm, density kg/m³). A plain number is
 * in the UXML's declared unit (temperature, pressure) or the field's named
 * one; a number with a unit word ("1000 KPA", "120 C") is converted. A field
 * that is present but cannot be read stops the import: reading it as absent
 * would put a labelled default where the drawing gave a value.
 */
function numberField(componentId, attributes, names, kind, plain = (v) => v) {
  for (const name of names) {
    const value = attributes[name];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) return { name, value: plain(value) };
    const match = VALUE_WITH_UNIT.exec(String(value));
    const unit = match?.[2].toUpperCase().replaceAll('°', 'DEG').replaceAll('³', '3') ?? '';
    const convert = !match ? null : unit === '' ? plain : SUFFIX[kind][unit] ?? null;
    if (!convert) {
      throw new UxmlImportError('UXML_FIELD_UNREADABLE', `${componentId}: ${name} = "${value}" is not a ${kind} LFEA can read.`, { componentId, field: name, value });
    }
    return { name, value: convert(Number(match[1])) };
  }
  return null;
}

/**
 * Returns a resolver: component attributes -> element properties, and a Set
 * of the labelled-default lines used (filled as components are resolved).
 */
export function createUxmlPropertyResolver(units = {}) {
  const used = new Set();
  const cache = new Map();
  const pressureFactor = PRESSURE_TO_KPA[String(units.pressure ?? 'kPa').trim().toUpperCase()];
  if (!pressureFactor) throw new UxmlImportError('UXML_PRESSURE_UNIT_UNSUPPORTED', `UXML pressure unit "${units.pressure}" is not supported.`);
  const temperatureUnit = String(units.temperature ?? 'C').trim().toUpperCase();
  if (!['C', 'F'].includes(temperatureUnit)) throw new UxmlImportError('UXML_TEMPERATURE_UNIT_UNSUPPORTED', `UXML temperature unit "${units.temperature}" is not supported.`);
  const toC = (value) => (temperatureUnit === 'F' ? (value - 32) * 5 / 9 : value);
  const toKPa = (value) => value * pressureFactor;

  function resolve(componentId, attributes) {
    const cacheKey = JSON.stringify(attributes);
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const material = String(attributes.MATERIAL ?? '').trim();
    if (material && !CARBON_STEEL_TEXT.test(material)) {
      throw new UxmlImportError('UXML_MATERIAL_NOT_SUPPORTED', `${componentId}: material "${material}" is not carbon steel. LFEA's UXML import analyses carbon steel only (thermal growth of A106 Grade B).`, { componentId, material });
    }
    used.add(material
      ? `material "${material}" read as carbon steel, A106 Grade B properties (${UXML_MATERIAL_LABELLED_DEFAULT})`
      : `no material: carbon steel, A106 Grade B properties (${UXML_MATERIAL_LABELLED_DEFAULT})`);
    used.add(`modulus ${CARBON_STEEL.modulusKPa / 1000} MPa used hot and cold, Poisson 0.292 (${UXML_MATERIAL_LABELLED_DEFAULT})`);

    const field = (names, kind, plain) => numberField(componentId, attributes, names, kind, plain);
    const t1 = field(['LFEA-T1-C', 'TEMPERATURE-1', 'T1', 'TEMPERATURE', 'DESIGN-TEMPERATURE', 'OPERATING-TEMPERATURE'], 'temperature', toC);
    if (!t1) used.add(`no temperature: T1 = ${INSTALLATION_C} °C, the installation temperature, so no thermal growth (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const p1 = field(['LFEA-P1-KPA', 'PRESSURE-1', 'P1', 'PRESSURE', 'DESIGN-PRESSURE', 'OPERATING-PRESSURE'], 'pressure', toKPa);
    if (!p1) used.add(`no pressure: P1 = 0 (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const t2 = field(['LFEA-T2-C', 'TEMPERATURE-2', 'T2'], 'temperature', toC);
    const t3 = field(['LFEA-T3-C', 'TEMPERATURE-3', 'T3'], 'temperature', toC);
    const hydro = field(['LFEA-HYDRO-KPA', 'HYDRO-PRESSURE', 'HYDROTEST-PRESSURE', 'TEST-PRESSURE', 'HP'], 'pressure', toKPa);
    for (const [names, label] of [[['LFEA-P2-KPA', 'PRESSURE-2', 'P2'], 'P2'], [['LFEA-P3-KPA', 'PRESSURE-3', 'P3'], 'P3']]) {
      const other = field(names, 'pressure', toKPa);
      if (other && Math.abs(other.value - (p1 ? p1.value : 0)) > 1e-6) {
        throw new UxmlImportError('UXML_PRESSURE_CASE_UNSUPPORTED', `${componentId}: ${other.name} (${other.value} kPa) differs from P1 (${p1 ? p1.value : 0} kPa). LFEA runs T2 and T3 with P1, so ${label} cannot be analysed as drawn.`, { componentId, field: other.name });
      }
    }
    const corrosion = field(['LFEA-CORROSION-MM', 'CORROSION-ALLOWANCE'], 'length');
    const pipeDensity = field(['MATERIAL-DENSITY-KG-M3'], 'density');
    const fluidDensity = field(['FLUID-DENSITY-KG-M3'], 'density');
    const fill = field(['FLUID-FILL-FRACTION'], 'fraction');
    if (!fluidDensity) used.add(`no fluid density: the pipe is empty (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const insulation = field(['INSULATION-THICKNESS'], 'length');
    let insulationDensity = field(['INSULATION-DENSITY-KG-M3'], 'density')?.value ?? null;
    if (insulation && insulation.value > 0 && insulationDensity === null) {
      insulationDensity = DEFAULT_INSULATION_DENSITY_KG_M3;
      used.add(`insulation with no density: ${DEFAULT_INSULATION_DENSITY_KG_M3} kg/m³ (${UXML_PROCESS_LABELLED_DEFAULT})`);
    }
    const properties = Object.freeze({
      materialNumber: CARBON_STEEL.number,
      materialName: CARBON_STEEL.name,
      modulusKPa: CARBON_STEEL.modulusKPa,
      poisson: CARBON_STEEL.poisson,
      pipeDensityKgCm3: pipeDensity ? pipeDensity.value / 1e6 : CARBON_STEEL.densityKgCm3,
      fluidDensityKgCm3: fluidDensity ? (fluidDensity.value * (fill ? fill.value : 1)) / 1e6 : 0,
      insulationThicknessMm: insulation ? insulation.value : 0,
      insulationDensityKgCm3: insulationDensity === null ? 0 : insulationDensity / 1e6,
      t1C: t1 ? t1.value : INSTALLATION_C,
      p1KPa: p1 ? p1.value : 0,
      t2C: t2 ? t2.value : null,
      t3C: t3 ? t3.value : null,
      hydroKPa: hydro ? hydro.value : null,
      corrosionMm: corrosion ? corrosion.value : 0,
    });
    cache.set(cacheKey, properties);
    return properties;
  }
  return { resolve, used };
}
