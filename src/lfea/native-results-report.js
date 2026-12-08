import { LINEAR_FEA_UNITS, ROTATIONAL_DOFS, TRANSLATIONAL_DOFS } from '../core/linear-fea-contract/index.js';

/**
 * Results tab: one load case and one report at a time, the way pipe stress
 * programs present output, instead of every case's raw tables at once.
 *
 * Display only. Values are the current raw B-3.3 execution and recovered
 * B-3.4 element actions, unchanged; the only arithmetic is unit conversion
 * for display (m -> mm, rad -> deg), stated in each column heading.
 */
export const LFEA_RESULTS_REPORTS = Object.freeze([
  Object.freeze({ reportId: 'DISPLACEMENTS', label: 'Displacements' }),
  Object.freeze({ reportId: 'RESTRAINT_LOADS', label: 'Restraint loads' }),
  Object.freeze({ reportId: 'ELEMENT_FORCES', label: 'Element forces' }),
  Object.freeze({ reportId: 'SUPPORT_ACTIONS', label: 'Support actions Fa / Fl / Fv' }),
]);
const ROLE_LABELS = Object.freeze({
  WEIGHT_BASE: 'Weight',
  WEIGHT_PRESSURE: 'Sustained (weight + pressure)',
  WEIGHT_PRESSURE_TEMPERATURE: 'Operating (weight + pressure + temperature)',
  WEIGHT_TEMPERATURE: 'Operating (weight + temperature)',
  WEIGHT_PRESSURE_TEMPERATURE_2: 'Operating at T2 (weight + pressure + T2)',
  WEIGHT_TEMPERATURE_2: 'Operating at T2 (weight + T2)',
  WEIGHT_PRESSURE_TEMPERATURE_3: 'Operating at T3 (weight + pressure + T3)',
  WEIGHT_TEMPERATURE_3: 'Operating at T3 (weight + T3)',
  WEIGHT_HYDROTEST: 'Hydrotest (water at 1000 kg/m³, no insulation, + hydrotest pressure)',
  UNIFORM_LOAD: 'Uniform load alone (g times element weight)',
  WEIGHT_PRESSURE_TEMPERATURE_UNIFORM: 'Operating with uniform loads (weight + pressure + temperature ± U)',
  WEIGHT_TEMPERATURE_UNIFORM: 'Operating with uniform loads (weight + temperature ± U)',
  WEIGHT_PRESSURE_TEMPERATURE_NO_FRICTION: 'Operating without friction (weight + pressure + temperature), the seismic base',
  WEIGHT_TEMPERATURE_NO_FRICTION: 'Operating without friction (weight + temperature), the seismic base',
});
const ACTION_FIELDS = Object.freeze(['fx', 'fy', 'fz', 'mx', 'my', 'mz']);
const MM_PER_M = 1000;
const DEG_PER_RAD = 180 / Math.PI;

/**
 * @param context.cases [{ caseId, caseRole, execution, recovery }]
 * @param context.nodeAt (elementId, end) => node label or null
 * @param context.nodeLabel (nodeId) => node label (lfeaNodeLabeler)
 * @param context.renderSupportActions (caseId) => element or null
 * @param context.authority { displacement, reaction, elementAction } authority labels
 * @param selection { caseId, reportId, basis } kept by the caller across re-renders
 */
export function lfeaResultsReportPicker(doc, context, selection, onSelect) {
  const state = normalise(context, selection);
  const wrap = doc.createElement('section');
  wrap.className = 'lfea-results-report';
  wrap.dataset.role = 'lfea-results-report';
  const controls = doc.createElement('div');
  controls.className = 'lfea-results-report__controls';
  const body = doc.createElement('div');
  body.className = 'lfea-results-report__body';
  wrap.append(controls, body);

  const choose = (patch) => {
    Object.assign(state, patch);
    onSelect?.({ ...state });
    draw();
  };
  function draw() {
    wrap.dataset.caseId = state.caseId;
    wrap.dataset.reportId = state.reportId;
    controls.replaceChildren(caseSelect(doc, context.cases, state, choose), reportButtons(doc, state, choose));
    if (state.reportId === 'ELEMENT_FORCES') controls.append(basisButtons(doc, state, choose));
    const caseResult = context.cases.find((row) => row.caseId === state.caseId);
    body.replaceChildren(...report(doc, context, caseResult, state));
  }
  draw();
  return wrap;
}

function normalise(context, selection) {
  const caseIds = context.cases.map((row) => row.caseId);
  return {
    caseId: caseIds.includes(selection?.caseId) ? selection.caseId : caseIds[0],
    reportId: LFEA_RESULTS_REPORTS.some((row) => row.reportId === selection?.reportId) ? selection.reportId : 'DISPLACEMENTS',
    basis: selection?.basis === 'GLOBAL' ? 'GLOBAL' : 'LOCAL',
  };
}

function caseSelect(doc, cases, state, choose) {
  const label = doc.createElement('label');
  label.className = 'lfea-results-report__case';
  label.append('Load case ');
  const select = doc.createElement('select');
  select.dataset.role = 'lfea-results-case-select';
  for (const row of cases) {
    const option = doc.createElement('option');
    option.value = row.caseId;
    option.textContent = `${row.caseId} · ${ROLE_LABELS[row.caseRole] ?? row.caseRole}`;
    option.selected = row.caseId === state.caseId;
    select.append(option);
  }
  select.addEventListener('change', () => choose({ caseId: select.value }));
  label.append(select);
  return label;
}

function reportButtons(doc, state, choose) {
  const group = doc.createElement('div');
  group.className = 'lfea-results-report__reports';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Report');
  for (const entry of LFEA_RESULTS_REPORTS) {
    group.append(toggle(doc, entry.label, 'lfea-results-report-button', entry.reportId,
      state.reportId === entry.reportId, () => choose({ reportId: entry.reportId })));
  }
  return group;
}

function basisButtons(doc, state, choose) {
  const group = doc.createElement('div');
  group.className = 'lfea-results-report__reports';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Element force basis');
  for (const [basis, label] of [['LOCAL', 'Local axes'], ['GLOBAL', 'Global axes']]) {
    group.append(toggle(doc, label, 'lfea-results-basis-button', basis,
      state.basis === basis, () => choose({ basis })));
  }
  return group;
}

function toggle(doc, label, role, value, active, onClick) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.role = role;
  button.dataset.value = value;
  button.setAttribute('aria-pressed', active ? 'true' : 'false');
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function report(doc, context, caseResult, state) {
  if (!caseResult) return [note(doc, 'No load case is available.')];
  if (state.reportId === 'SUPPORT_ACTIONS') {
    const support = context.renderSupportActions?.(caseResult.caseId) ?? null;
    return [support ?? note(doc, `No support actions are published for ${caseResult.caseId}.`)];
  }
  if (state.reportId === 'ELEMENT_FORCES') return elementForces(doc, context, caseResult, state.basis);
  const reactions = state.reportId === 'RESTRAINT_LOADS';
  const rows = reactions ? caseResult.execution.reactions : caseResult.execution.displacement;
  return nodeTable(doc, rows, reactions, reactions ? context.authority.reaction : context.authority.displacement, context.nodeLabel);
}

/** One row per node, six DOF columns; a node's reaction rows on one DOF (a restraint and a spring) add. */
function nodeTable(doc, rows, reactions, authority, labelFor) {
  const byNode = new Map();
  for (const row of rows) {
    if (!byNode.has(row.nodeId)) byNode.set(row.nodeId, {});
    const values = byNode.get(row.nodeId);
    values[row.dof] = reactions ? (values[row.dof] ?? 0) + row.value : row.value;
  }
  const dofs = [...TRANSLATIONAL_DOFS, ...ROTATIONAL_DOFS];
  const scale = (dof) => (reactions ? 1 : TRANSLATIONAL_DOFS.includes(dof) ? MM_PER_M : DEG_PER_RAD);
  const unit = (dof) => (TRANSLATIONAL_DOFS.includes(dof)
    ? (reactions ? LINEAR_FEA_UNITS.force : 'mm')
    : (reactions ? moment() : 'deg'));
  const columns = dofs.map((dof) => ({
    label: `${reactions ? dofName(dof, true) : dofName(dof, false)} [${unit(dof)}]`,
    values: [...byNode.values()].map((values) => (values[dof] === undefined ? null : values[dof] * scale(dof))),
    decimals: reactions ? null : (TRANSLATIONAL_DOFS.includes(dof) ? 3 : 4),
  }));
  const nodes = [...byNode.keys()];
  const label = labelFor ?? nodeLabel;
  return [
    note(doc, `${reactions ? 'Loads on the restraints' : 'Node displacements'}, global axes · ${nodes.length} nodes · ${authority}`),
    table(doc, ['Node'], nodes.map((nodeId) => [label(nodeId)]), columns),
  ];
}

function elementForces(doc, context, caseResult, basis) {
  const key = basis === 'GLOBAL' ? 'global' : 'local';
  const keys = [];
  const values = ACTION_FIELDS.map(() => []);
  for (const action of caseResult.recovery.elementActions) {
    for (const end of ['I', 'J']) {
      keys.push([action.elementId, end, context.nodeAt?.(action.elementId, end) ?? '—']);
      ACTION_FIELDS.forEach((field, index) => values[index].push(action[key][end][field]));
    }
  }
  const columns = ACTION_FIELDS.map((field, index) => ({
    label: `${field.toUpperCase()} [${field.startsWith('f') ? LINEAR_FEA_UNITS.force : moment()}]`,
    values: values[index],
    decimals: null,
  }));
  return [
    note(doc, `Element end forces and moments, ${basis === 'GLOBAL' ? 'global' : 'element local'} axes · `
      + `${caseResult.recovery.elementActions.length} elements · ${context.authority.elementAction}`),
    table(doc, ['Element', 'End', 'Node'], keys, columns),
  ];
}

function table(doc, keyLabels, keys, columns) {
  const wrap = doc.createElement('div');
  wrap.className = 'lfea-results-table-wrap lfea-results-report__table-wrap';
  const node = doc.createElement('table');
  node.className = 'lfea-journey-table lfea-results-table lfea-results-report__table';
  const head = doc.createElement('tr');
  for (const label of [...keyLabels, ...columns.map((column) => column.label)]) {
    const th = doc.createElement('th'); th.textContent = label; head.append(th);
  }
  node.append(head);
  const decimals = columns.map((column) => column.decimals ?? forceDecimals(column.values));
  keys.forEach((key, rowIndex) => {
    const tr = doc.createElement('tr');
    for (const value of key) { const td = doc.createElement('td'); td.textContent = String(value); tr.append(td); }
    columns.forEach((column, index) => {
      const td = doc.createElement('td'); td.textContent = number(column.values[rowIndex], decimals[index]); tr.append(td);
    });
    node.append(tr);
  });
  // CAESAR-style maximum row: the largest magnitude in each column and where it is.
  const max = doc.createElement('tr');
  max.className = 'lfea-results-report__max';
  max.dataset.role = 'lfea-results-report-max';
  const th = doc.createElement('th'); th.colSpan = keyLabels.length; th.textContent = 'Max |value|'; max.append(th);
  columns.forEach((column, index) => {
    const at = largest(column.values);
    const td = doc.createElement('td');
    td.textContent = at < 0 ? '—' : number(column.values[at], decimals[index]);
    if (at >= 0) td.title = keys[at].join(' ');
    max.append(td);
  });
  node.append(max);
  wrap.append(node);
  return wrap;
}

function largest(values) {
  let at = -1;
  values.forEach((value, index) => {
    if (Number.isFinite(value) && (at < 0 || Math.abs(value) > Math.abs(values[at]))) at = index;
  });
  return at;
}
/** Forces and moments: whole units once the column reaches 100, else two decimals. */
function forceDecimals(values) {
  const peak = Math.max(0, ...values.filter(Number.isFinite).map(Math.abs));
  return peak >= 100 ? 0 : 2;
}
function number(value, decimals) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const text = value.toFixed(decimals);
  return Number(text) === 0 ? (0).toFixed(decimals) : text;
}
function dofName(dof, reaction) {
  const axis = dof.slice(-1);
  if (TRANSLATIONAL_DOFS.includes(dof)) return reaction ? `F${axis}` : `D${axis}`;
  return reaction ? `M${axis}` : `R${axis}`;
}
function moment() { return LINEAR_FEA_UNITS.moment.replace('*', '·'); }
/** "IXP.N20010" is CAESAR node 20010. */
export function nodeLabel(nodeId) {
  return String(nodeId ?? '').replace(/^[A-Z]+\.N(?=\d)/u, '');
}

/**
 * Node labels as a CAESAR user reads them. Points LFEA adds inside a bend
 * (tangent T0/T1, arc A1..) have no CAESAR number, so "IXP.NACCDB.E19.A1"
 * becomes "bend 20180–20190 · A1", named by the bend's own end nodes.
 */
export function lfeaNodeLabeler(preFlight) {
  const ends = new Map();
  for (const row of preFlight?.preparation?.structuralPreparation?.segmentBindings ?? []) {
    const span = ends.get(row.sourceSegmentId) ?? { first: null, last: null };
    if (span.first === null && /^\d+$/u.test(String(row.startNodeId))) span.first = String(row.startNodeId);
    if (/^\d+$/u.test(String(row.endNodeId))) span.last = String(row.endNodeId);
    ends.set(row.sourceSegmentId, span);
  }
  return (nodeId) => {
    const text = String(nodeId ?? '').replace(/^[A-Z]+\.N/u, '');
    const inner = /^(.+)\.([A-Z]+\d+)$/u.exec(text);
    const span = inner ? ends.get(inner[1]) : null;
    return span?.first && span?.last ? `bend ${span.first}–${span.last} · ${inner[2]}` : text;
  };
}
function note(doc, text) {
  const p = doc.createElement('p');
  p.className = 'lfea-journey-copy lfea-results-report__note';
  p.textContent = text;
  return p;
}
