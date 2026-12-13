import {
  createLfeaCaseSelectionPreferences,
  lfeaCaseSelectionBrowserStorage,
} from './lfea-case-selection-preferences.js';

export const LFEA_PIPELINE_CASE_SELECTION_PANEL_SCHEMA = 'lfea-pipeline-case-selection-panel/v1';

/**
 * The Load-case step's primary control: pick which of the model's own
 * analysis cases belong to the current pre-flight.
 *
 * Execution deliberately does not live here. Applying a selection regenerates
 * governed preparation because the requested case set is sealed into its
 * identity. The Run step consumes that already-retained requested case set and
 * invokes the existing analysis callback without changing any engineering
 * inputs.
 */
const EMPTY_MESSAGE = 'Load a model and run Error check to see its analysis cases.';

const CASE_PRESENTATION = Object.freeze({
  WEIGHT_HANGER_PRELOAD: {
    label: 'W+H', description: 'Weight + hanger preload', category: 'STANDARD_HANGER',
  },
  WEIGHT_PRESSURE_HANGER_PRELOAD: {
    label: 'W+P1+H', description: 'Weight + pressure + hanger preload', category: 'STANDARD_HANGER',
  },
  WEIGHT_TEMPERATURE_HANGER_PRELOAD: {
    label: 'W+T1+H', description: 'Weight + thermal + hanger preload', category: 'STANDARD_HANGER',
  },
  WEIGHT_PRESSURE_TEMPERATURE_HANGER_PRELOAD: {
    label: 'W+P1+T1+H', description: 'Weight + pressure + thermal + hanger preload', category: 'STANDARD_HANGER',
  },
  WEIGHT_BASE: { label: 'W', description: 'Weight', category: 'STANDARD' },
  WEIGHT_PRESSURE: { label: 'W+P1', description: 'Weight + pressure', category: 'STANDARD' },
  WEIGHT_TEMPERATURE: { label: 'W+T1', description: 'Weight + thermal', category: 'STANDARD' },
  WEIGHT_PRESSURE_TEMPERATURE: { label: 'W+P1+T1', description: 'Weight + pressure + thermal', category: 'STANDARD' },
  // CAESAR's other operating temperatures: offered, never selected by default.
  WEIGHT_PRESSURE_2_TEMPERATURE: { label: 'W+P2+T1', description: 'T1 with independently declared P2', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_2_TEMPERATURE_HANGER_PRELOAD: { label: 'W+P2+T1+H', description: 'T1 with independently declared P2 and predefined hanger preload', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_TEMPERATURE_2_HANGER_PRELOAD: { label: 'W+P1+T2+H', description: 'T2 with pressure and predefined hanger preload', category: 'OTHER_CONDITION' },
  WEIGHT_TEMPERATURE_2_HANGER_PRELOAD: { label: 'W+T2+H', description: 'T2 with predefined hanger preload', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_TEMPERATURE_3_HANGER_PRELOAD: { label: 'W+P1+T3+H', description: 'T3 with pressure and predefined hanger preload', category: 'OTHER_CONDITION' },
  WEIGHT_TEMPERATURE_3_HANGER_PRELOAD: { label: 'W+T3+H', description: 'T3 with predefined hanger preload', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_TEMPERATURE_2: { label: 'W+P1+T2', description: 'Weight + pressure + second operating temperature', category: 'OTHER_CONDITION' },
  WEIGHT_TEMPERATURE_2: { label: 'W+T2', description: 'Weight + second operating temperature', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_TEMPERATURE_3: { label: 'W+P1+T3', description: 'Weight + pressure + third operating temperature', category: 'OTHER_CONDITION' },
  WEIGHT_TEMPERATURE_3: { label: 'W+T3', description: 'Weight + third operating temperature', category: 'OTHER_CONDITION' },
  WEIGHT_HYDROTEST: { label: 'WW+HP', description: 'Hydrotest: pipe full of water (1000 kg/m3, LFEA default), no insulation + hydrotest pressure', category: 'OTHER_CONDITION' },
  // CAESAR's uniform loads in g (U1, U2, ...): many cases share a role, so each shows its own label.
  UNIFORM_LOAD: { label: null, labelFromCase: true, description: 'Uniform load (g times element weight) alone', category: 'OTHER_CONDITION' },
  WEIGHT_PRESSURE_TEMPERATURE_UNIFORM: { label: null, labelFromCase: true, description: 'Weight + pressure + thermal + uniform loads (seismic)', category: 'OTHER_CONDITION', needsSeismicBase: true },
  WEIGHT_TEMPERATURE_UNIFORM: { label: null, labelFromCase: true, description: 'Weight + thermal + uniform loads (seismic)', category: 'OTHER_CONDITION', needsSeismicBase: true },
  // The seismic cases' friction-free base: the occasional check subtracts it from each.
  WEIGHT_PRESSURE_TEMPERATURE_NO_FRICTION: { label: 'W+P1+T1 (no friction)', description: 'Weight + pressure + thermal without support friction: the base of the seismic occasional check', category: 'OTHER_CONDITION', seismicBase: true },
  WEIGHT_TEMPERATURE_NO_FRICTION: { label: 'W+T1 (no friction)', description: 'Weight + thermal without support friction: the base of the seismic occasional check', category: 'OTHER_CONDITION', seismicBase: true },
  APPLIED_FORCE_SET: { label: null, description: 'Declared applied force set', category: 'FORCE_SET' },
  AUTHORED_APPLIED_MECHANICAL: { label: null, description: 'Authored nodal load', category: 'AUTHORED' },
});

export function defaultLfeaPipelineCaseIds(availableCases) {
  const preferredCategory = availableCases.some((row) => row.category === 'STANDARD_HANGER')
    ? 'STANDARD_HANGER'
    : 'STANDARD';
  return availableCases
    .filter((row) => row.category === preferredCategory)
    .map((row) => row.caseId);
}

export function mountLfeaPipelineCaseSelectionPanel(hostElement, options = {}) {
  if (!hostElement || typeof hostElement.append !== 'function') {
    throw new TypeError('Case selection panel requires a host element.');
  }
  if (typeof options.getPreFlight !== 'function') {
    throw new TypeError('Case selection panel requires options.getPreFlight.');
  }
  const documentRef = options.documentRef ?? hostElement.ownerDocument ?? document;
  return new LfeaPipelineCaseSelectionPanelController(hostElement, documentRef, options).init();
}

export class LfeaPipelineCaseSelectionPanelController {
  constructor(hostElement, documentRef, options) {
    this.hostElement = hostElement;
    this.documentRef = documentRef;
    this.options = options;
    this.preferences = options.preferences
      ?? createLfeaCaseSelectionPreferences(lfeaCaseSelectionBrowserStorage(documentRef?.defaultView));
    this.elements = null;
    this.initialized = false;
    this.selected = new Set();
    this.selectionExplicit = false;
    this.sourceSemanticHash = null;
    this.message = EMPTY_MESSAGE;
    this.error = '';
  }

  init() {
    if (this.initialized) return this;
    this.elements = createCaseSelectionSection(this.documentRef);
    this.hostElement.append(this.elements.section);
    this.elements.applyButton.addEventListener('click', () => this.applySelection());
    this.initialized = true;
    this.refresh();
    return this;
  }

  availableCases() {
    const cases = this.options.getPreFlight()?.preparation?.physicalPreparation?.physicalCases;
    if (!Array.isArray(cases)) return [];
    return cases
      .map((row) => {
        const presentation = CASE_PRESENTATION[row.caseRole] ?? null;
        const token = row.caseId.slice(row.caseId.indexOf('-') + 1);
        return {
          caseId: row.caseId,
          label: presentation?.label
            ?? (presentation?.labelFromCase ? row.loadCase?.presentation?.label : null) ?? token,
          description: presentation?.description ?? row.caseRole,
          category: presentation?.category ?? 'OTHER',
          seismicBase: presentation?.seismicBase === true,
          needsSeismicBase: presentation?.needsSeismicBase === true,
        };
      })
      .sort((left, right) => compareCases(left, right));
  }

  /** Selected case IDs, defaulting to the governed standard family until the user edits it. */
  getSelectedCaseIds() {
    this.synchronizeSourceSelectionState();
    const available = this.availableCases();
    if (!this.selectionExplicit) return defaultLfeaPipelineCaseIds(available);
    return available.filter((row) => this.selected.has(row.caseId)).map((row) => row.caseId);
  }

  /** Case IDs sealed into the currently retained pre-flight. */
  getAppliedCaseIds() {
    const ids = this.options.getPreFlight()?.preparation?.requestedCaseIds;
    return Array.isArray(ids) ? [...ids] : [];
  }

  /** Stable source identity used only to invalidate presentation state on model replacement. */
  sourceSemanticIdentity() {
    const preFlight = this.options.getPreFlight?.() ?? null;
    const identity = preFlight?.sourceSummary?.sourceSemanticHash
      ?? preFlight?.intake?.inputXmlSource?.semanticHash
      ?? null;
    return typeof identity === 'string' && identity.trim() !== '' ? identity : null;
  }

  /**
   * Explicit checkbox choices belong to one sealed source model. Regenerating
   * pre-flight for different requested cases on that same source must preserve
   * the choice; replacing the source must not inherit it merely because case
   * IDs such as IXP-W happen to be reused.
   */
  synchronizeSourceSelectionState() {
    const current = this.sourceSemanticIdentity();
    if (current === null) {
      if (this.sourceSemanticHash !== null) this.resetSelectionForSource(null);
      return null;
    }
    if (this.sourceSemanticHash === null) {
      this.resetSelectionForSource(current);
      return current;
    }
    if (this.sourceSemanticHash !== current) this.resetSelectionForSource(current);
    return current;
  }

  resetSelectionForSource(sourceSemanticHash) {
    this.selected.clear();
    this.selectionExplicit = false;
    this.sourceSemanticHash = sourceSemanticHash;
    if (sourceSemanticHash !== null) {
      const availableCaseIds = this.availableCases().map((row) => row.caseId);
      const stored = this.preferences?.load(sourceSemanticHash, availableCaseIds);
      if (stored !== null && stored !== undefined) {
        this.selected = new Set(stored);
        this.selectionExplicit = true;
      }
    }
    this.message = EMPTY_MESSAGE;
    this.error = '';
  }

  saveSelectionPreference() {
    if (!this.selectionExplicit || this.sourceSemanticHash === null) return;
    this.preferences?.save(this.sourceSemanticHash, [...this.selected]);
  }

  /**
   * Read-only Run custody. A native intake starts at W; when H-bearing cases
   * exist that untouched seed may not bypass the Load-case choice. Explicitly
   * selected comparison cases are allowed once the same set is actually sealed
   * into pre-flight.
   */
  getRunCaseCustody() {
    const sourceSemanticHash = this.synchronizeSourceSelectionState();
    const available = this.availableCases();
    const hangerIds = available
      .filter((row) => row.category === 'STANDARD_HANGER')
      .map((row) => row.caseId);
    const selectedCaseIds = this.getSelectedCaseIds();
    const appliedCaseIds = this.getAppliedCaseIds();
    if (hangerIds.length === 0) {
      const ready = !this.selectionExplicit || sameCaseIds(selectedCaseIds, appliedCaseIds);
      return Object.freeze({
        ready, reason: ready ? null : 'Load-case selection changed. Apply selection before Run.',
        selectedCaseIds, appliedCaseIds, hangerCaseIds: [],
      });
    }
    if (sourceSemanticHash === null) {
      return Object.freeze({
        ready: false,
        reason: 'Hanger-preload cases are available but source identity is unavailable. Re-run Error check before Run.',
        selectedCaseIds,
        appliedCaseIds,
        hangerCaseIds: hangerIds,
      });
    }
    if (this.selectionExplicit) {
      const ready = sameCaseIds(selectedCaseIds, appliedCaseIds);
      return Object.freeze({
        ready,
        reason: ready ? null : 'Load-case selection changed. Apply selection before Run.',
        selectedCaseIds,
        appliedCaseIds,
        hangerCaseIds: hangerIds,
      });
    }
    const ready = sameCaseIds(selectedCaseIds, appliedCaseIds);
    return Object.freeze({
      ready,
      reason: ready
        ? null
        : 'Hanger-preload cases are available but the displayed default selection is not sealed into this pre-flight. Apply the Load-case selection before Run.',
      selectedCaseIds,
      appliedCaseIds,
      hangerCaseIds: hangerIds,
    });
  }

  applySelection() {
    this.error = '';
    try {
      const caseIds = this.getSelectedCaseIds();
      if (caseIds.length === 0) throw new Error('Select at least one analysis case.');
      if (sameCaseIds(caseIds, this.getAppliedCaseIds())) {
        // Reapplying an identical case set must not invalidate existing review.
        this.message = `Already applied ${caseIds.length} case(s). Pre-flight and Error Check authorization are unchanged.`;
      } else {
        this.options.onApplyCaseSelection?.(caseIds);
        this.message = `Requested ${caseIds.length} case(s). The pre-flight was regenerated for this selection. `
          + 'A changed case set needs fresh Error Check acceptance before Run.';
      }
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.refresh();
  }

  refresh() {
    const available = this.availableCases();
    const selected = new Set(this.getSelectedCaseIds());
    const applied = new Set(this.getAppliedCaseIds());
    const { list } = this.elements;
    list.replaceChildren();
    if (available.length === 0) {
      list.append(emptyRow(this.documentRef, 'No analysis cases yet.'));
    } else {
      let lastCategory = null;
      for (const row of available) {
        if (row.category !== lastCategory) {
          list.append(categoryHeading(this.documentRef, row.category));
          lastCategory = row.category;
        }
        list.append(caseRow(
          this.documentRef,
          row,
          selected.has(row.caseId),
          applied.has(row.caseId),
          (caseId, checked) => {
            if (!this.selectionExplicit) {
              this.selected = new Set(defaultLfeaPipelineCaseIds(available));
              this.selectionExplicit = true;
            }
            if (checked) this.selected.add(caseId); else this.selected.delete(caseId);
            // A seismic case brings its friction-free base: the occasional check needs both.
            if (checked && row.needsSeismicBase) {
              for (const base of available.filter((entry) => entry.seismicBase)) this.selected.add(base.caseId);
              this.refresh();
            }
            this.saveSelectionPreference();
          },
        ));
      }
    }
    if (this.error === '' && available.length > 0 && this.message === EMPTY_MESSAGE) {
      const runCustody = this.getRunCaseCustody();
      this.message = !runCustody.ready
        ? runCustody.reason
        : applied.size > 0
          ? `${applied.size} case(s) are in the current pre-flight. Change the selection here or continue to Run.`
          : `${available.length} case(s) available. Choose which to analyze, then Apply selection.`;
    }
    if (available.length === 0) this.message = EMPTY_MESSAGE;
    this.elements.status.textContent = this.error === '' ? this.message : this.error;
    this.elements.status.dataset.status = this.error === '' ? 'ok' : 'error';
    this.elements.applyButton.disabled = available.length === 0;
    return this;
  }

  getSnapshot() {
    return Object.freeze({
      schema: LFEA_PIPELINE_CASE_SELECTION_PANEL_SCHEMA,
      availableCaseIds: Object.freeze(this.availableCases().map((row) => row.caseId)),
      selectedCaseIds: Object.freeze(this.getSelectedCaseIds()),
      appliedCaseIds: Object.freeze(this.getAppliedCaseIds()),
    });
  }

  destroy() {
    if (this.elements) this.elements.section.remove();
    this.elements = null;
    this.initialized = false;
  }
}

const CATEGORY_ORDER = Object.freeze({
  STANDARD_HANGER: 0, STANDARD: 1, OTHER_CONDITION: 2, FORCE_SET: 3, AUTHORED: 4, OTHER: 5,
});
const CATEGORY_LABELS = Object.freeze({
  STANDARD_HANGER: 'Hanger-preload analysis cases',
  STANDARD: 'Analysis cases',
  OTHER_CONDITION: 'Other conditions (T2, T3, hydrotest) — not selected by default',
  FORCE_SET: 'Declared force sets — alternative directions, never summed together',
  AUTHORED: 'Authored nodal loads',
  OTHER: 'Other cases',
});

function compareCases(left, right) {
  const byCategory = CATEGORY_ORDER[left.category] - CATEGORY_ORDER[right.category];
  if (byCategory !== 0) return byCategory;
  return left.caseId < right.caseId ? -1 : left.caseId > right.caseId ? 1 : 0;
}

function sameCaseIds(left, right) {
  if (left.length !== right.length) return false;
  const expected = [...right].sort();
  return [...left].sort().every((caseId, index) => caseId === expected[index]);
}

function createCaseSelectionSection(doc) {
  const section = doc.createElement('section');
  section.className = 'lfea-pipeline-case-selection';
  section.dataset.role = 'lfea-pipeline-case-selection-panel';
  const title = doc.createElement('h2');
  title.textContent = 'Load cases';
  const intro = doc.createElement('p');
  intro.className = 'lfea-pipeline-case-selection__intro';
  intro.textContent = 'Choose and seal physical cases for this pre-flight. Apply changed cases before Error Check approval. Checkbox choices are saved locally as preferences only; they never restore Run authorization.';
  const list = doc.createElement('div');
  list.className = 'lfea-pipeline-case-selection__list';
  list.dataset.role = 'lfea-pipeline-case-list';
  const toolbar = doc.createElement('div');
  toolbar.className = 'lfea-pipeline-case-selection__toolbar';
  const applyButton = doc.createElement('button');
  applyButton.type = 'button';
  applyButton.dataset.action = 'lfea-pipeline-apply-cases';
  applyButton.textContent = 'Apply selection';
  toolbar.append(applyButton);
  const status = doc.createElement('output');
  status.dataset.role = 'lfea-pipeline-case-selection-status';
  section.append(title, intro, list, toolbar, status);
  return { section, list, toolbar, applyButton, status };
}

function categoryHeading(doc, category) {
  const heading = doc.createElement('p');
  heading.className = 'lfea-pipeline-case-selection__category';
  heading.textContent = CATEGORY_LABELS[category] ?? category;
  return heading;
}

function caseRow(doc, row, checked, applied, onToggle) {
  const label = doc.createElement('label');
  label.className = 'lfea-pipeline-case-selection__row';
  label.dataset.caseId = row.caseId;
  label.dataset.applied = String(applied);
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.dataset.role = 'lfea-pipeline-case-checkbox';
  input.addEventListener('change', () => onToggle(row.caseId, input.checked));
  const name = doc.createElement('strong');
  name.textContent = row.label;
  const description = doc.createElement('span');
  description.textContent = row.description;
  const custody = doc.createElement('small');
  custody.className = 'lfea-pipeline-case-selection__custody';
  custody.textContent = applied ? 'In current pre-flight' : '';
  label.append(input, name, description, custody);
  return label;
}

function emptyRow(doc, text) {
  const p = doc.createElement('p');
  p.className = 'panel-empty';
  p.textContent = text;
  return p;
}
