/**
 * Code-check summary for the Code checks tab, the view entry-level pipe
 * stress tools open on: does the run pass, where is the highest ratio for
 * each stress category, and which checks are closest to their allowable.
 *
 * Display projection only. Stress, allowable and utilization are read from
 * the published B31 application exactly as the code engine sealed them
 * (utilization = calculated / allowable); nothing is recalculated. A check
 * is "over" when its published utilization exceeds 1. Pa are shown as MPa.
 */
import { sealLfeaB31ExpansionEnvelope } from './native-b31-expansion-envelope.js';

export const LFEA_B31_SUMMARY_SCHEMA = 'lfea-b31-code-summary/v1';
export const LFEA_B31_SUMMARY_TOP_COUNT = 20;

const CATEGORY_LABELS = Object.freeze({
  SUSTAINED: 'Sustained',
  DISPLACEMENT_STRESS_RANGE: 'Expansion',
  EXPANSION_RANGE_ENVELOPE: 'Expansion envelope',
  OCCASIONAL: 'Occasional',
});
const KIND_LABELS = Object.freeze({
  STRAIGHT_PIPE: 'Pipe', BEND: 'Bend', REDUCER: 'Reducer', TEE: 'Tee', BRANCH: 'Tee',
});
const PA_PER_MPA = 1e6;

export function buildLfeaB31CodeSummary(b31State, preFlight) {
  const application = b31State?.application;
  if (b31State?.publicationCurrentness !== 'CURRENT' || !application?.results?.length) return null;
  const bindings = preFlight?.preparation?.structuralPreparation?.segmentBindings ?? [];
  const locate = locator(bindings);
  const rows = application.results
    .map((row) => summaryRow(row, locate))
    .sort((a, b) => b.ratio - a.ratio || compare(a.checkId, b.checkId))
    .map((row, index) => Object.freeze({ ...row, rank: index + 1 }));
  const categories = [...new Set(rows.map((row) => row.category))].sort(byCategoryOrder).map((category) => {
    const inCategory = rows.filter((row) => row.category === category);
    return Object.freeze({
      category,
      label: inCategory[0].categoryLabel,
      checkCount: inCategory.length,
      overCount: inCategory.filter((row) => row.over).length,
      governing: inCategory[0],
    });
  });
  const overCount = rows.filter((row) => row.over).length;
  return Object.freeze({
    schema: LFEA_B31_SUMMARY_SCHEMA,
    applicationId: application.applicationId,
    checkCount: rows.length,
    overCount,
    pass: overCount === 0,
    maxRatio: rows[0].ratio,
    categories: Object.freeze(categories),
    // With T2 or T3: the sealed per-point envelope of the expansion ranges.
    expansionEnvelope: envelopeView(sealLfeaB31ExpansionEnvelope(application), locate),
    top: Object.freeze(rows.slice(0, LFEA_B31_SUMMARY_TOP_COUNT)),
    rows: Object.freeze(rows),
  });
}

function envelopeView(envelope, locate) {
  if (envelope === null) return null;
  const point = envelope.points.find((row) => row.governingCheckId === envelope.governing.governingCheckId);
  const end = String(point.codePointId).endsWith('.J') ? 'J' : 'I';
  const where = locate(point.componentId, end);
  return Object.freeze({
    record: envelope,
    governing: Object.freeze({
      elementId: point.componentId, end, kind: where.kind, node: where.node,
      caseLabel: caseLabel(`${point.governingCaseId}-MINUS-${point.fromCaseId}`),
      stressMpa: point.calculatedStress / PA_PER_MPA,
      allowableMpa: point.allowableStress / PA_PER_MPA,
      ratio: point.utilization,
    }),
  });
}

function summaryRow(row, locate) {
  const result = row.codeResult;
  const end = String(result.codePointId ?? '').endsWith('.J') ? 'J' : 'I';
  const where = locate(result.componentId, end);
  return Object.freeze({
    checkId: row.checkId,
    category: result.category,
    categoryLabel: CATEGORY_LABELS[result.category] ?? result.category,
    elementId: result.componentId,
    end,
    kind: where.kind,
    node: where.node,
    caseLabel: caseLabel(result.combinationId),
    stressMpa: result.calculatedStress / PA_PER_MPA,
    allowableMpa: result.allowableStress / PA_PER_MPA,
    ratio: result.utilization,
    over: result.utilization > 1,
    status: result.status,
  });
}

/** Node at an element end, as the user knows it from CAESAR. Stations inside
 * a bend have no CAESAR number, so they are given as the bend's end nodes. */
function locator(bindings) {
  const byElement = new Map(bindings.map((row) => [row.elementId, row]));
  const bySource = new Map();
  for (const row of bindings) {
    if (!bySource.has(row.sourceSegmentId)) bySource.set(row.sourceSegmentId, []);
    bySource.get(row.sourceSegmentId).push(row);
  }
  return (elementId, end) => {
    const binding = byElement.get(elementId);
    if (!binding) return { kind: null, node: null };
    const kind = KIND_LABELS[binding.componentKind] ?? titleCase(binding.componentKind);
    const node = String(end === 'J' ? binding.endNodeId : binding.startNodeId);
    if (/^\d+$/u.test(node)) return { kind, node };
    const chain = bySource.get(binding.sourceSegmentId) ?? [binding];
    const first = chain.map((row) => String(row.startNodeId)).find((id) => /^\d+$/u.test(id));
    const last = chain.map((row) => String(row.endNodeId)).reverse().find((id) => /^\d+$/u.test(id));
    return { kind, node: first && last ? `within ${first}–${last}` : node };
  };
}

function caseLabel(combinationId) {
  const text = String(combinationId ?? '');
  // Occasional: SUS-PLUS-OCC-MINUS-BASE reads "SUS + |OCC − BASE|".
  const [sustained, increment] = text.includes('-PLUS-') ? text.split('-PLUS-') : [null, text];
  const range = increment.split('-MINUS-');
  const label = range.length === 2 ? `${range[0]} − ${range[1]}` : increment;
  return sustained === null ? label : `${sustained} + |${label}|`;
}

function titleCase(value) {
  const text = String(value ?? '').toLowerCase().replace(/_/gu, ' ');
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
function byCategoryOrder(a, b) {
  const rank = (value) => (CATEGORY_ORDER.includes(value) ? CATEGORY_ORDER.indexOf(value) : CATEGORY_ORDER.length);
  return rank(a) - rank(b) || compare(a, b);
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
