/**
 * Material and process data for a UXML component, with a labelled default
 * for each value the drawing does not give.
 *
 * The editor carries material, insulation and fluid as engineering fields
 * (MATERIAL, INSULATION-THICKNESS, INSULATION-DENSITY-KG-M3, FLUID-DENSITY-KG-M3,
 * FLUID-FILL-FRACTION, MATERIAL-DENSITY-KG-M3) and lets the user add any
 * other field. LFEA reads these added fields, in the UXML's own pressure and
 * temperature units: LFEA-T1-C (or TEMPERATURE, DESIGN-TEMPERATURE),
 * LFEA-P1-KPA (or PRESSURE, DESIGN-PRESSURE) and LFEA-CORROSION-MM.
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
const INSTALLATION_C = 21;
const DEFAULT_INSULATION_DENSITY_KG_M3 = 200;

const PRESSURE_TO_KPA = Object.freeze({ KPA: 1, PA: 0.001, MPA: 1000, BAR: 100, PSI: 6.894757 });

function numberField(attributes, names) {
  for (const name of names) {
    const value = attributes[name];
    if (value === undefined || value === null || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return { name, value: number };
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

    const t1 = numberField(attributes, ['LFEA-T1-C', 'T1', 'TEMPERATURE', 'DESIGN-TEMPERATURE', 'OPERATING-TEMPERATURE']);
    if (!t1) used.add(`no temperature: T1 = ${INSTALLATION_C} °C, the installation temperature, so no thermal growth (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const p1 = numberField(attributes, ['LFEA-P1-KPA', 'P1', 'PRESSURE', 'DESIGN-PRESSURE', 'OPERATING-PRESSURE']);
    if (!p1) used.add(`no pressure: P1 = 0 (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const corrosion = numberField(attributes, ['LFEA-CORROSION-MM', 'CORROSION-ALLOWANCE']);
    const pipeDensity = numberField(attributes, ['MATERIAL-DENSITY-KG-M3']);
    const fluidDensity = numberField(attributes, ['FLUID-DENSITY-KG-M3']);
    const fill = numberField(attributes, ['FLUID-FILL-FRACTION']);
    if (!fluidDensity) used.add(`no fluid density: the pipe is empty (${UXML_PROCESS_LABELLED_DEFAULT})`);
    const insulation = numberField(attributes, ['INSULATION-THICKNESS']);
    let insulationDensity = numberField(attributes, ['INSULATION-DENSITY-KG-M3'])?.value ?? null;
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
      t1C: t1 ? toC(t1.value) : INSTALLATION_C,
      p1KPa: p1 ? p1.value * pressureFactor : 0,
      corrosionMm: corrosion ? corrosion.value : 0,
    });
    cache.set(cacheKey, properties);
    return properties;
  }
  return { resolve, used };
}
