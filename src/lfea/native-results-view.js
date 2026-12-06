import { LINEAR_FEA_UNITS } from '../core/linear-fea-contract/index.js';
import { lfeaNodeLabeler, lfeaResultsReportPicker, nodeLabel } from './native-results-report.js';
import { lfeaSupportFrictionLabel, lfeaUnilateralActiveSetLabel } from './unilateral-active-set.js';

const AUTHORITY = Object.freeze({
  displacement: 'RAW_B3.3_DISPLACEMENT',
  reaction: 'RAW_B3.3_REACTION',
  elementAction: 'RECOVERED_B3.4_ELEMENT_ACTION',
});

export function mountLfeaNativeResultsView(root) {
  if (!root?.ownerDocument) throw new TypeError('Native Results root is required.');
  let current = null;
  // The chosen load case and report survive re-renders (e.g. after a code check).
  let selection = null;
  function update(
    executionState,
    resultsState,
    publicationReadiness = null,
    supportPublicationState = null,
    preFlight = null,
  ) {
    current = {
      executionState,
      resultsState,
      publicationReadiness,
      supportPublicationState,
    };
    render(root, executionState, resultsState, publicationReadiness, supportPublicationState, {
      preFlight, selection, onSelect: (next) => { selection = next; },
    });
    return current;
  }
  function destroy() {
    current = null;
    root.replaceChildren();
  }
  return Object.freeze({ update, destroy, getState: () => current });
}

function render(
  root,
  executionState,
  resultsState,
  publicationReadiness,
  supportPublicationState,
  { preFlight, selection, onSelect },
) {
  const doc = root.ownerDocument;
  const section = doc.createElement('section');
  section.className = 'lfea-results-panel';
  section.dataset.currentness = resultsState?.currentness ?? 'NONE';
  section.append(header(doc, resultsState));

  if (resultsState?.currentness !== 'CURRENT' || !resultsState.results) {
    if (publicationReadiness) section.append(publicationReadinessPanel(doc, publicationReadiness));
    section.append(nonCurrentMessage(doc, executionState, resultsState));
    root.replaceChildren(section);
    return;
  }

  const batch = resultsState.results;
  const activeSet = executionState?.execution?.unilateralActiveSet ?? null;
  const cases = batch.caseRecoveries.map((caseResult) => ({
    caseId: caseResult.caseId,
    caseRole: caseResult.caseRole,
    recovery: caseResult.recovery,
    execution: executionState.execution.caseExecutions
      .find((candidate) => candidate.caseId === caseResult.caseId)?.execution ?? { displacement: [], reactions: [] },
  }));
  const labelNode = lfeaNodeLabeler(preFlight);
  section.append(lfeaResultsReportPicker(doc, {
    cases,
    nodeLabel: labelNode,
    nodeAt: elementEndNode(preFlight, labelNode),
    authority: AUTHORITY,
    renderSupportActions: (caseId) => supportActionsReport(doc, supportPublicationState, activeSet, caseId),
  }, selection, onSelect));

  // Everything that identifies and qualifies the run, folded: it is evidence
  // for review, not what a reader looks at first.
  const evidence = doc.createElement('details');
  evidence.className = 'lfea-results-evidence';
  evidence.dataset.role = 'lfea-results-evidence';
  const evidenceTitle = doc.createElement('summary');
  evidenceTitle.textContent = 'Run evidence: support basis, publication readiness and identities';
  evidence.append(evidenceTitle);
  const frictionBasis = lfeaSupportFrictionLabel(activeSet);
  const basisTable = factTable(doc, [
    ['One-way and gapped support basis', lfeaUnilateralActiveSetLabel(activeSet)],
    ...(frictionBasis ? [['Support friction basis', frictionBasis]] : []),
  ]);
  basisTable.dataset.role = 'lfea-results-unilateral-basis';
  basisTable.dataset.status = activeSet?.status ?? 'NONE';
  evidence.append(basisTable);
  if (publicationReadiness) evidence.append(publicationReadinessPanel(doc, publicationReadiness));
  evidence.append(factTable(doc, [
    ['Recovery batch', batch.recoveryBatchId],
    ['Recovery status', batch.status],
    ['Raw execution batch', batch.rawExecutionBatchId],
    ['Recovery profile identity', batch.recoveryProfileSemanticHash],
    ['Force-field stations/span', declared(batch.recoveryProfile.elementForceStationsPerSpan)],
    ['Code-point consistency tolerance', declared(batch.recoveryProfile.codePointConsistencyTolerance)],
    ['Local + global actions retained', batch.recoveryProfile.retainLocalAndGlobalActions ? 'YES' : 'NO'],
    ['Mechanical model identity', batch.modelSemanticHash],
    ['Stiffness identity', batch.stiffnessStateHash],
    ['Load identity', batch.loadStateHash],
  ]));
  for (const caseResult of batch.caseRecoveries) evidence.append(caseIdentities(doc, caseResult));
  if (supportPublicationState) evidence.append(supportAuthorityFacts(doc, supportPublicationState, activeSet));
  section.append(evidence);
  root.replaceChildren(section);
}

/** CAESAR node at an element end, from the prepared segment bindings. */
function elementEndNode(preFlight, labelNode) {
  const bindings = new Map((preFlight?.preparation?.structuralPreparation?.segmentBindings ?? [])
    .map((row) => [row.elementId, row]));
  return (elementId, end) => {
    const binding = bindings.get(elementId);
    if (!binding) return null;
    return labelNode(end === 'J' ? binding.endNodeId : binding.startNodeId);
  };
}

function header(doc, resultsState) {
  const headerNode = doc.createElement('header');
  headerNode.className = 'lfea-results-header';
  const title = doc.createElement('h2');
  title.textContent = 'Results authority';
  const badge = doc.createElement('span');
  badge.className = 'lfea-journey-status';
  badge.textContent = resultsState?.currentness ?? 'NONE';
  headerNode.append(title, badge);
  const note = doc.createElement('p');
  note.className = 'lfea-journey-copy';
  note.textContent = 'Raw B-3.3 solver quantities, recovered B-3.4 element actions, support-action projections and code-applied quantities are separate engineering authorities.';
  const wrapper = doc.createElement('div');
  wrapper.append(headerNode, note);
  return wrapper;
}

function publicationReadinessPanel(doc, readiness) {
  const section = doc.createElement('section');
  section.className = 'lfea-results-publication-readiness';
  section.append(subheading(doc, 'Engineering publication readiness'));
  section.append(publicationStage(doc, 'Support actions Fa / Fl / Fv', readiness.supportActions));
  section.append(publicationStage(doc, 'B31 code application', readiness.b31Code));
  return section;
}

function publicationStage(doc, label, stage) {
  const block = doc.createElement('div');
  block.className = 'lfea-results-publication-stage';
  block.dataset.status = stage.status;
  block.append(factTable(doc, [
    [label, stage.status],
    ['Existing governed producer chain', stage.producerChain.join(' → ')],
  ]));
  if (stage.reasonCodes.length) {
    block.append(codeList(doc, 'Blocked because', stage.reasonCodes));
  }
  return block;
}

function supportAuthorityFacts(doc, state, activeSet) {
  const section = doc.createElement('section');
  section.className = 'lfea-results-support-publication';
  section.dataset.currentness = state.publicationCurrentness ?? 'NONE';
  section.append(subheading(doc, 'Support actions — gravity/tangent engineering triad'));
  section.append(factTable(doc, [
    ['Support authority', state.authorityCurrentness ?? 'NONE'],
    ['Support publication', state.publicationCurrentness ?? 'NONE'],
    ['Support authority identity', state.authority?.semanticHash ?? null],
    ['Support basis', supportBasisLabel(state, activeSet)],
  ]));
  if (state.publicationCurrentness !== 'CURRENT' && state.publicationStaleReasonCodes?.length) {
    section.append(codeList(doc, 'Publication stale reasons', state.publicationStaleReasonCodes));
  }
  return section;
}

/** The Support actions report for one case: its basis, then Fa / Fl / Fv per support. */
function supportActionsReport(doc, state, activeSet, caseId) {
  if (!state) return null;
  const block = doc.createElement('div');
  block.className = 'lfea-results-support-publication';
  block.dataset.currentness = state.publicationCurrentness ?? 'NONE';
  const basis = supportBasisLabel(state, activeSet);
  if (basis) block.append(text(doc, `Support basis: ${basis}`));
  if (state.publicationCurrentness !== 'CURRENT' || !state.publications) {
    block.append(text(doc, `Support actions are ${state.publicationCurrentness ?? 'not published'} for the current run.`));
    if (state.publicationStaleReasonCodes?.length) {
      block.append(codeList(doc, 'Publication stale reasons', state.publicationStaleReasonCodes));
    }
    return block;
  }
  const row = state.publications.find((entry) => entry.publication.loadCaseId === caseId);
  if (!row) return null;
  block.append(supportCaseTable(doc, row.publication));
  return block;
}

function supportBasisLabel(state, activeSet) {
  const reviewer = state.authorization?.reviewerIdentity ?? null;
  if (!reviewer) return null;
  const liftedOff = (activeSet?.cases ?? [])
    .filter((row) => row.liftedOff.length > 0)
    .map((row) => `${row.caseId}: ${row.liftedOff.map((lift) => lift.sourceNodeId).join(', ')}`);
  const liftNote = liftedOff.length
    ? ` One-way supports lifted off by ${activeSet.sourceId} report zero (${liftedOff.join('; ')}).`
    : '';
  const friction = activeSet?.supportFriction?.enabled && activeSet.supportFriction.restraintCount > 0
    ? ` Friction at sliding supports (${activeSet.supportFriction.sourceId}) is included in Fa, Fl and Fv, as in the node reactions.`
    : '';
  return reviewer.startsWith('NOT ENGINEER-REVIEWED')
    ? `DERIVED from the model restraints used by the solve (up = opposite of gravity, global X/Y/Z axes).${liftNote}${friction} NOT ENGINEER-REVIEWED.`
    : `Reviewed by ${reviewer}.${liftNote}${friction}`;
}

function supportCaseTable(doc, publication) {
  const unit = publication.units?.force ?? LINEAR_FEA_UNITS.force;
  const table = tableWithHead(doc, [
    'Node', `Fa [${unit}]`, `Fl [${unit}]`, `Fv [${unit}]`, 'Triad status', 'Triad reason', 'Sign convention',
  ]);
  for (const action of publication.actions) {
    table.append(tableRow(doc, [
      nodeLabel(action.nodeId),
      force(action.fAxial),
      force(action.fLateral),
      force(action.fVertical),
      action.triadStatus,
      action.triadReason,
      action.reportingSignConvention,
    ]));
  }
  return scrollWrap(doc, table);
}

function nonCurrentMessage(doc, executionState, resultsState) {
  const block = doc.createElement('div');
  block.className = 'lfea-results-noncurrent';
  if (resultsState?.currentness === 'STALE') {
    block.append(text(doc,
      'Retained recovery evidence is STALE relative to current raw/source/model authority. Engineering values are intentionally hidden from the current Results surface.'));
    block.append(codeList(doc, 'Stale reasons', resultsState.staleReasonCodes));
    if (resultsState.results?.recoveryBatchId) {
      block.append(factTable(doc, [['Retained recovery batch', resultsState.results.recoveryBatchId]]));
    }
    return block;
  }
  const rawCurrent = executionState?.currentness === 'CURRENT';
  block.append(text(doc, rawCurrent
    ? 'A current raw execution exists, but governed B-3.4 recovery has not produced current Results.'
    : 'Run a reviewed native analysis to create current raw execution before Results recovery.'));
  return block;
}

function caseIdentities(doc, caseResult) {
  const section = doc.createElement('section');
  section.className = 'lfea-results-case';
  const title = doc.createElement('h4');
  title.textContent = `${caseResult.caseId} · ${caseResult.caseRole}`;
  section.append(title, factTable(doc, [
    ['Raw execution status', caseResult.executionStatus],
    ['Raw execution identity', caseResult.executionHash],
    ['Physical load identity', caseResult.physicalLoadCaseHash],
    ['Recovery identity', caseResult.recoveryHash],
    ['Recovery evidence identity', caseResult.recoveryEvidenceHash],
  ]));
  return section;
}

/** Support forces in whole newtons; the published value is unchanged. */
function force(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const text = value.toFixed(Math.abs(value) >= 100 ? 0 : 2);
  return Number(text) === 0 ? '0' : text;
}

function factTable(doc, rows) {
  const table = doc.createElement('table');
  table.className = 'lfea-journey-table';
  for (const [label, value] of rows) {
    const tr = doc.createElement('tr');
    const th = doc.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    const td = doc.createElement('td');
    td.textContent = display(value);
    tr.append(th, td);
    table.append(tr);
  }
  return table;
}

function tableWithHead(doc, labels) {
  const table = doc.createElement('table');
  table.className = 'lfea-journey-table lfea-results-table';
  const tr = doc.createElement('tr');
  for (const label of labels) {
    const th = doc.createElement('th');
    th.textContent = label;
    tr.append(th);
  }
  table.append(tr);
  return table;
}

function tableRow(doc, values) {
  const tr = doc.createElement('tr');
  for (const value of values) {
    const td = doc.createElement('td');
    td.textContent = display(value);
    tr.append(td);
  }
  return tr;
}

function scrollWrap(doc, table) {
  const wrap = doc.createElement('div');
  wrap.className = 'lfea-results-table-wrap';
  wrap.append(table);
  return wrap;
}
function subheading(doc, value) {
  const heading = doc.createElement('h4');
  heading.textContent = value;
  return heading;
}
function text(doc, value) {
  const p = doc.createElement('p');
  p.className = 'lfea-journey-copy';
  p.textContent = value;
  return p;
}
function codeList(doc, label, values) {
  const box = doc.createElement('div');
  box.append(subheading(doc, label));
  const list = doc.createElement('ul');
  for (const value of values ?? []) {
    const li = doc.createElement('li');
    const code = doc.createElement('code');
    code.textContent = value;
    li.append(code);
    list.append(li);
  }
  box.append(list);
  return box;
}
function declared(entry) {
  return entry ? `${entry.value} · ${entry.source}` : null;
}
function display(value) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}
