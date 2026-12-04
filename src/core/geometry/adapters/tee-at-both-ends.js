/**
 * An element with a welding tee at each end (two tees back to back, common
 * on headers) gets B31J tee flexibility at one end only. The production tee
 * stage (inputxml-production-branch-modifiers.js) builds one set of end
 * springs and rigid offsets per element, in one local frame, and the two tees
 * need not share a plane. So the first tee junction in node order keeps its
 * flexibility on this element, and at the other the element joins its tee
 * rigidly: slightly stiffer there than CAESAR. Both ends are still checked
 * with B31J tee SIFs. Labelled default LFEA_TEE_FLEXIBILITY_FIRST_END_ONLY,
 * NOT ENGINEER-REVIEWED. Before 2026-12-03 such a model stopped.
 *
 * This names the elements on import, from the same rule the stage uses: a
 * welding tee is a node with a TYPE 3 SIF on one of its elements and exactly
 * three elements meeting there; junctions go in ASCII node order.
 */
export const TEE_AT_BOTH_ENDS_LABELLED_DEFAULT = 'LFEA_TEE_FLEXIBILITY_FIRST_END_ONLY';
const WELDING_TEE_TYPE = 3;
const NOT_REVIEWED = 'NOT ENGINEER-REVIEWED (tee flexibility at one end of an element that has a welding tee at each end)';

/** Elements with a welding tee at each end, and which end keeps the flexibility. */
export function teesAtBothEnds(segments) {
  const incident = new Map();
  for (const segment of segments) {
    for (const nodeId of [String(segment.startNodeId), String(segment.endNodeId)]) {
      incident.set(nodeId, (incident.get(nodeId) ?? 0) + 1);
    }
  }
  const teeNodes = new Set();
  for (const segment of segments) {
    const ends = new Set([String(segment.startNodeId), String(segment.endNodeId)]);
    for (const sif of segment.meta?.analysis?.sifs ?? []) {
      const nodeId = String(sif.nodeId);
      if (Number(sif.typeCode) === WELDING_TEE_TYPE && ends.has(nodeId) && incident.get(nodeId) === 3) teeNodes.add(nodeId);
    }
  }
  return segments
    .filter((segment) => teeNodes.has(String(segment.startNodeId)) && teeNodes.has(String(segment.endNodeId)))
    .map((segment) => {
      const [first, second] = [String(segment.startNodeId), String(segment.endNodeId)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return Object.freeze({
        segmentId: segment.id, sourceFeatureId: segment.sourceComponentUid ?? null,
        flexibleAtNodeId: first, rigidAtNodeId: second,
      });
    });
}

/** Push the finding for such elements, if any. */
export function diagnoseTeesAtBothEnds(segments, diagnostics) {
  const rows = teesAtBothEnds(segments);
  if (rows.length === 0) return rows;
  diagnostics.push({
    severity: 'warn',
    // Accepted before the run: it changes the stiffness at the second tee.
    disposition: 'CONDITIONAL',
    code: 'TEE_FLEXIBILITY_AT_ONE_END_ONLY',
    message: `${rows.length} element(s) have a welding tee at each end: ${rows.map((row) => `${row.flexibleAtNodeId}-${row.rigidAtNodeId}`).join(', ')}. Each gets B31J tee flexibility at its first tee (${rows.map((row) => row.flexibleAtNodeId).join(', ')}) and joins the other rigidly; both ends are checked with B31J tee SIFs.`,
    data: { elements: rows, labelledDefault: TEE_AT_BOTH_ENDS_LABELLED_DEFAULT, review: NOT_REVIEWED },
  });
  return rows;
}
