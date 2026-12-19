import {
  LFEA_SUPPORT_FRICTION_SETTING_DEFAULT,
  LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT,
  LFEA_SUPPORT_FRICTION_SOURCE,
} from '../lfea/support-friction.js';

export { LFEA_SUPPORT_FRICTION_SETTING_DEFAULT, LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT } from '../lfea/support-friction.js';

/**
 * The model's support friction setting: whether the friction coefficients its
 * supports give (CAESAR FRIC_COEF) act in the weight cases
 * (src/lfea/support-friction.js).
 *
 * On by default (owner decision D1), labelled LFEA_SUPPORT_FRICTION_DEFAULT_ON,
 * because CAESAR applies a support's friction coefficient wherever one is
 * given. The Model tab can switch it off per model (by the loaded file's
 * SHA-256), for example to compare with a CAESAR case run without friction.
 *
 * It enters the run as a run option, not through the pre-flight, and the run
 * seals it in the execution's active-set record (enabled and settingSourceId).
 * Changing it marks a run made with the other setting STALE
 * (native-execution-authority.js), so the change needs a fresh Run.
 */
export const LFEA_SUPPORT_FRICTION_SETTING_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA support friction setting)';
export const LFEA_SUPPORT_FRICTION_STALE_REASON = 'SUPPORT_FRICTION_SETTING_CHANGED';

export const LFEA_SUPPORT_FRICTION_OPTIONS = Object.freeze([
  Object.freeze({ value: 'ON', label: 'On: friction in the weight cases (W, W+P, W+P+T)' }),
  Object.freeze({ value: 'OFF', label: 'Off: supports slide freely, friction coefficients not applied' }),
]);

const selectionsByModel = new Map();

/** 'ON' or 'OFF' as chosen for a model, or null when it runs on the default. */
export function lfeaSupportFrictionSelection(modelKey) {
  return selectionsByModel.get(modelKey) ?? null;
}

/** Choose a model's setting ('ON', 'OFF', or null for the default). Returns the setting. */
export function setLfeaSupportFrictionSelection(modelKey, selection) {
  if (selection === null || selection === '' || selection === undefined) selectionsByModel.delete(modelKey);
  else selectionsByModel.set(modelKey, requireSelection(selection));
  return lfeaSupportFrictionSetting(lfeaSupportFrictionSelection(modelKey));
}

/** The setting for a selection, or for the default when null. */
export function lfeaSupportFrictionSetting(selection) {
  const assumed = selection === null || selection === undefined;
  const resolved = assumed ? 'ON' : requireSelection(selection);
  const option = LFEA_SUPPORT_FRICTION_OPTIONS.find((entry) => entry.value === resolved);
  return Object.freeze({
    enabled: resolved === 'ON',
    assumed,
    sourceId: assumed ? LFEA_SUPPORT_FRICTION_SETTING_DEFAULT : LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT,
    reviewer: LFEA_SUPPORT_FRICTION_SETTING_REVIEWER,
    label: assumed
      ? `${option.label} (default ${LFEA_SUPPORT_FRICTION_SETTING_DEFAULT}, ${LFEA_SUPPORT_FRICTION_SOURCE}; `
        + `switch off on the Model tab; ${LFEA_SUPPORT_FRICTION_SETTING_REVIEWER})`
      : `${option.label} (chosen on the Model tab; ${LFEA_SUPPORT_FRICTION_SETTING_REVIEWER})`,
  });
}

/** The run options carrying a selection into the native execution authority. */
export function lfeaSupportFrictionRunOptions(selection) {
  const setting = lfeaSupportFrictionSetting(selection);
  return Object.freeze({ supportFriction: setting.enabled, supportFrictionSettingSourceId: setting.sourceId });
}

/** The Model-tab control. onChanged receives 'ON', 'OFF', or null for the default. */
export function createLfeaSupportFrictionControl(doc, { selection = null, onChanged } = {}) {
  const root = doc.createElement('fieldset');
  root.className = 'lfea-support-friction-setting';
  root.dataset.role = 'lfea-support-friction-setting';
  const legend = doc.createElement('legend');
  legend.textContent = 'Support friction (friction coefficients on supports)';
  const select = doc.createElement('select');
  select.dataset.role = 'lfea-support-friction-mode';
  select.setAttribute('aria-label', legend.textContent);
  select.append(option(doc, '', `Default: on (${LFEA_SUPPORT_FRICTION_SETTING_DEFAULT})`));
  for (const entry of LFEA_SUPPORT_FRICTION_OPTIONS) select.append(option(doc, entry.value, entry.label));
  select.value = selection ?? '';
  const label = doc.createElement('p');
  label.dataset.role = 'lfea-support-friction-label';
  label.textContent = `${lfeaSupportFrictionSetting(selection).label} A change takes effect at the next Run.`;
  select.addEventListener('change', () => onChanged?.(select.value || null));
  root.append(legend, select, label);
  return root;
}

function requireSelection(selection) {
  if (!LFEA_SUPPORT_FRICTION_OPTIONS.some((entry) => entry.value === selection)) {
    const error = new TypeError(`Unknown support friction setting: ${String(selection)}.`);
    error.code = 'LFEA_SUPPORT_FRICTION_SETTING_UNKNOWN';
    throw error;
  }
  return selection;
}

function option(doc, value, text) {
  const element = doc.createElement('option');
  element.value = value;
  element.textContent = text;
  return element;
}
