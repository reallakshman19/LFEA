import {
  BOURDON_MODES,
  productionCapabilityProfileFor,
} from '../core/linear-piping-analysis-consumer/production-capability-profile.js';

/**
 * The model's Bourdon setting: which pressure effects become structural load.
 *
 *   NONE                       pressure stress only (CAESAR's install default)
 *   TRANSLATION                plus pressure elongation of the pipe
 *   TRANSLATION_AND_ROTATION   plus bend opening (LFEA's default, as before)
 *
 * Neither InputXML nor an ACCDB export carries the job's setting, so when the
 * user has not chosen one the run uses a labelled default. It is
 * TRANSLATION_AND_ROTATION, so every existing benchmark and pass mark stays
 * put (BM4_L was run that way). The finding says that CAESAR's own default is
 * NONE, and the Model-tab control makes that one click away.
 *
 * The choice is kept per model (by the loaded file's SHA-256), and enters the
 * run through the sealed pre-flight: the pressure loads' authorized effects
 * and the production capability profile, whose hash the executor, recovery
 * and publication checks read back. Changing it re-runs the pre-flight.
 */
export const LFEA_BOURDON_SETTING_DEFAULT = 'LFEA_BOURDON_SETTING_DEFAULT';
export const LFEA_BOURDON_SETTING_EXPLICIT = 'LFEA_UI_EXPLICIT_BOURDON_SETTING';
export const LFEA_BOURDON_DEFAULT_MODE = 'TRANSLATION_AND_ROTATION';
export const LFEA_BOURDON_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA Bourdon setting)';

export const LFEA_BOURDON_OPTIONS = Object.freeze([
  Object.freeze({ value: 'NONE', label: 'None: pressure stress only (CAESAR default)' }),
  Object.freeze({ value: 'TRANSLATION', label: 'Translation: pressure elongation, no bend opening' }),
  Object.freeze({ value: 'TRANSLATION_AND_ROTATION', label: 'Translation and rotation: elongation and bend opening' }),
]);

const selectionsByModel = new Map();

/** The mode chosen for a model, or null when it runs on the default. */
export function lfeaBourdonSelection(modelKey) {
  return selectionsByModel.get(modelKey) ?? null;
}

/** Choose a model's mode; null returns it to the default. Returns the setting. */
export function setLfeaBourdonSelection(modelKey, mode) {
  if (mode === null || mode === '' || mode === undefined) selectionsByModel.delete(modelKey);
  else selectionsByModel.set(modelKey, requireMode(mode));
  return lfeaBourdonSetting(lfeaBourdonSelection(modelKey));
}

/** The setting a pre-flight uses for a chosen mode, or for the default when null. */
export function lfeaBourdonSetting(mode) {
  const assumed = mode === null || mode === undefined;
  const resolved = assumed ? LFEA_BOURDON_DEFAULT_MODE : requireMode(mode);
  const option = LFEA_BOURDON_OPTIONS.find((entry) => entry.value === resolved);
  return Object.freeze({
    mode: resolved,
    assumed,
    sourceId: assumed ? LFEA_BOURDON_SETTING_DEFAULT : LFEA_BOURDON_SETTING_EXPLICIT,
    reviewer: LFEA_BOURDON_REVIEWER,
    label: assumed
      ? `${option.label} (default ${LFEA_BOURDON_SETTING_DEFAULT}; CAESAR's own default is NONE; ${LFEA_BOURDON_REVIEWER})`
      : `${option.label} (chosen on the Model tab; ${LFEA_BOURDON_REVIEWER})`,
  });
}

/**
 * Pre-FEA preparation options carrying the setting: the capability profile
 * for the pressure loads and the stiffness pre-flight, and the finding that
 * labels the default on a model with pressure.
 */
export function lfeaBourdonPreparationOptions(preparationOptions, mode) {
  const setting = lfeaBourdonSetting(mode);
  const capabilityProfile = productionCapabilityProfileFor(setting.mode);
  const base = preparationOptions ?? {};
  return {
    ...base,
    authorityOptions: { ...(base.authorityOptions ?? {}), capabilityProfile },
    stiffnessOptions: { ...(base.stiffnessOptions ?? {}), capabilityProfile },
    basisFindings: (sourcePreparation) => lfeaBourdonFindings(setting, sourcePreparation),
  };
}

/** One ADVISORY finding when the default applies to a model with pressure. */
export function lfeaBourdonFindings(setting, sourcePreparation) {
  if (!setting.assumed) return [];
  const pressured = (sourcePreparation?.loadBindings ?? []).filter((row) => row.pressure?.active === true);
  if (pressured.length === 0) return [];
  return [{
    code: LFEA_BOURDON_SETTING_DEFAULT,
    category: 'PRESSURE',
    severity: 'WARNING',
    disposition: 'ADVISORY',
    capabilityEffects: ['PRESSURE_STRUCTURAL_EFFECTS'],
    sourceFeatureIds: pressured.map((row) => row.sourceFeatureId),
    message: `Bourdon setting not in the file: ${pressured.length} pressurised element(s) run with `
      + `${setting.mode} (LFEA default), so pressure elongates the pipe and opens bends. `
      + 'CAESAR\'s own default is NONE. Choose the job\'s setting on the Model tab.',
    technicalBasis: 'Neither InputXML nor an ACCDB export records the CAESAR job\'s Bourdon setting. '
      + 'TRANSLATION_AND_ROTATION keeps LFEA\'s results as before (BM4_L was run with it). '
      + LFEA_BOURDON_REVIEWER,
    evidence: { labelledDefault: LFEA_BOURDON_SETTING_DEFAULT, mode: setting.mode, caesarDefault: 'NONE' },
    remediation: 'Set Bourdon on the Model tab to the CAESAR job\'s setting (Special Execution Parameters).',
    approximationEligible: false,
    authorizationRequired: false,
  }];
}

/** The Model-tab control. onChanged receives the chosen mode, or null for the default. */
export function createLfeaBourdonControl(doc, { mode = null, onChanged } = {}) {
  const root = doc.createElement('fieldset');
  root.className = 'lfea-bourdon-setting';
  root.dataset.role = 'lfea-bourdon-setting';
  const legend = doc.createElement('legend');
  legend.textContent = 'Bourdon (pressure elongation and bend opening)';
  const select = doc.createElement('select');
  select.dataset.role = 'lfea-bourdon-mode';
  select.setAttribute('aria-label', legend.textContent);
  select.append(option(doc, '', `Default: ${lfeaBourdonSetting(null).mode} (${LFEA_BOURDON_SETTING_DEFAULT})`));
  for (const entry of LFEA_BOURDON_OPTIONS) select.append(option(doc, entry.value, entry.label));
  select.value = mode ?? '';
  const label = doc.createElement('p');
  label.dataset.role = 'lfea-bourdon-label';
  label.textContent = lfeaBourdonSetting(mode).label;
  select.addEventListener('change', () => onChanged?.(select.value || null));
  root.append(legend, select, label);
  return root;
}

function requireMode(mode) {
  if (!BOURDON_MODES.includes(mode)) {
    const error = new TypeError(`Unknown Bourdon setting: ${String(mode)}.`);
    error.code = 'LFEA_BOURDON_SETTING_UNKNOWN';
    throw error;
  }
  return mode;
}

function option(doc, value, text) {
  const element = doc.createElement('option');
  element.value = value;
  element.textContent = text;
  return element;
}
