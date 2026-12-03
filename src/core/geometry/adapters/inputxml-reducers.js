import { attributeValue, firstElement } from './inputxml-tag-scanner.js';

/**
 * Reducer geometry for InputXML elements, declared or inferred.
 *
 * The ten-cylinder reducer solve reads `segment.meta.reducer` (the outlet
 * size), and the B31 check reads a REDUCER child feature on the element's
 * source record (practical-b31-fittings.js). The ACCDB adapter has always set
 * both from CAESAR's INPUT_REDUCERS table. InputXML set neither from geometry,
 * so an InputXML reducer was labelled ten-cylinder but solved as a uniform
 * stick at its own size.
 *
 * Declared: a <REDUCER> child with DIAMETER2 > 0 now sets the outlet size,
 * with THICKNESS2, or the joining element's wall when that is 0 (as the ACCDB
 * adapter does).
 *
 * Inferred: CAESAR's InputXML export can drop the reducer record and keep
 * only the size change (BM4 has four). Where exactly two elements meet at a
 * node and their sizes differ by more than 1%, the element that ends there is
 * read as a concentric reducer from its own size to the size of the element
 * that starts there, when:
 *   - it is plain pipe (not a rigid, bend or tee),
 *   - the other element starts at the node (CAESAR's carry-forward order),
 *   - it is no longer than twice the larger OD (B16.9 reducers are at most
 *     about 1.6 times the large-end OD long; a long run that steps down is a
 *     step, which CAESAR also treats as plain pipe on both sides), and
 *   - the other element declares a wall.
 * This is a labelled default, LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE, NOT
 * ENGINEER-REVIEWED. The cone angle, r2 and L2 then come from the B31 check's
 * own labelled defaults. What the file cannot say is the reducer's own
 * small-end wall when it differs from the next element's: BM4's 10x8 reducer
 * is 12.7 mm there, the bend after it 15.09 mm.
 *
 * A size change at an in-line node that the rule does not take is named in
 * one ADVISORY finding: both sides stay plain pipe at their own size.
 */
export const INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT = 'LFEA_REDUCER_INFERRED_FROM_SIZE_CHANGE';
export const INPUTXML_REDUCER_INFERENCE_RULE = Object.freeze({
  sizeDifferenceOverLargerOd: 0.01,
  maximumLengthOverLargerOd: 2,
});
const NOT_REVIEWED = 'NOT ENGINEER-REVIEWED (reducer inferred from a size change, no reducer record in the file)';
const REDUCER_TAGS = ['REDUCER', 'REDUCERS', 'REDU', 'REDC', 'REDE'];
const SENTINEL = -1.0101;
const SENTINEL_TOLERANCE = 0.001;

/** Set `meta.reducer` on declared and inferred reducers; report what was inferred. */
export function resolveInputXmlReducers(edges, segments, diagnostics) {
  const edgeByIndex = new Map(edges.map((edge) => [edge.index, edge]));
  const incident = new Map();
  for (const segment of segments) {
    for (const nodeId of [segment.startNodeId, segment.endNodeId]) {
      if (!incident.has(nodeId)) incident.set(nodeId, []);
      incident.get(nodeId).push(segment);
    }
  }
  for (const segment of segments) {
    const declared = firstElement(edgeByIndex.get(segment.meta.sourceIndex)?.tag.inner ?? '', REDUCER_TAGS);
    if (declared) declareReducer(segment, declared.attributes, incident.get(segment.endNodeId) ?? []);
  }
  const inferred = [];
  const skipped = [];
  for (const [nodeId, list] of incident) {
    if (list.length !== 2 || !differentSize(list[0], list[1])) continue;
    const candidate = list.find((segment) => segment.endNodeId === nodeId) ?? null;
    const other = list.find((segment) => segment !== candidate && segment.startNodeId === nodeId) ?? null;
    if (candidate?.meta.reducer || other?.meta.reducer) continue;
    const reason = skipReason(candidate, other);
    const sizes = { nodeId, fromOuterDiameter: candidate?.diameter ?? list[0].diameter, toOuterDiameter: other?.diameter ?? list[1].diameter };
    if (reason) {
      skipped.push({ ...sizes, reason, sourceFeatureIds: list.map((segment) => segment.sourceComponentUid) });
      continue;
    }
    candidate.meta.reducer = {
      toOuterDiameter: other.diameter,
      toWallThickness: other.thickness,
      alpha: null,
      r1SourceUnits: null,
      r2SourceUnits: null,
      inferred: true,
      basis: INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT,
    };
    inferred.push({
      ...sizes, sourceFeatureId: candidate.sourceComponentUid, fromNodeId: candidate.startNodeId,
      fromWallThickness: candidate.thickness, toWallThickness: other.thickness, length: candidate.length,
    });
  }
  if (inferred.length > 0) {
    diagnostics.push({
      severity: 'warn',
      // Accepted before the run like any other simplification: it changes the
      // stiffness and the code check of these elements.
      disposition: 'CONDITIONAL',
      code: 'INPUTXML_REDUCER_INFERRED_FROM_SIZE_CHANGE',
      message: `${inferred.length} element(s) carry no reducer record but end where the pipe changes size: ${inferred.map(describe).join('; ')}. Each is modelled and checked as a concentric reducer, its small-end wall taken from the next element.`,
      data: { reducers: inferred, rule: INPUTXML_REDUCER_INFERENCE_RULE, labelledDefault: INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT, review: NOT_REVIEWED },
    });
  }
  if (skipped.length > 0) {
    diagnostics.push({
      severity: 'warn',
      disposition: 'ADVISORY',
      code: 'INPUTXML_SIZE_CHANGE_NOT_INFERRED',
      message: `The pipe changes size at node(s) ${skipped.map((row) => `${row.nodeId} (${row.reason})`).join(', ')} with no reducer record. Both sides are modelled and checked as plain pipe at their own size.`,
      data: { nodes: skipped, rule: INPUTXML_REDUCER_INFERENCE_RULE },
    });
  }
  return { inferred, skipped };
}

/** The REDUCER child feature an inferred reducer adds to its element's source record. */
export function inferredReducerChildFeatures(parentFeatureId, segment) {
  const reducer = segment?.meta?.reducer;
  if (!reducer?.inferred) return [];
  return [Object.freeze({
    sourceFeatureId: `${parentFeatureId}/REDUCER[0]`,
    parentFeatureId,
    kind: 'REDUCER',
    ordinal: 0,
    inferred: true,
    labelledDefault: INPUTXML_REDUCER_INFERRED_LABELLED_DEFAULT,
    review: NOT_REVIEWED,
    // In the file's own length unit, as a declared <REDUCER> would be.
    rawAttributes: Object.freeze({
      ALPHA: '0', DIAMETER2: String(reducer.toOuterDiameter), L2: '0', R2: '0', THICKNESS2: String(reducer.toWallThickness),
    }),
  })];
}

function declareReducer(segment, attributes, atOutlet) {
  const toOuterDiameter = positive(attributeValue(attributes, 'DIAMETER2'));
  if (toOuterDiameter === null) return;
  const joining = atOutlet.find((other) => other !== segment && other.startNodeId === segment.endNodeId
    && Math.abs(other.diameter - toOuterDiameter) <= INPUTXML_REDUCER_INFERENCE_RULE.sizeDifferenceOverLargerOd * toOuterDiameter);
  const toWallThickness = positive(attributeValue(attributes, 'THICKNESS2')) ?? positive(joining?.thickness);
  // Without an outlet wall the solve keeps the uniform section, and the B31
  // check says "no wall at DIAMETER2" for the same element.
  if (toWallThickness === null) return;
  segment.meta.reducer = {
    toOuterDiameter,
    toWallThickness,
    alpha: positive(attributeValue(attributes, 'ALPHA')),
    r1SourceUnits: positive(attributeValue(attributes, 'R1')),
    r2SourceUnits: positive(attributeValue(attributes, 'R2')),
  };
}

function skipReason(candidate, other) {
  if (!candidate || !other) return 'elements do not run into each other';
  if (candidate.type !== 'PIPE') return `element ending there is ${String(candidate.type).toLowerCase()}`;
  if (!(other.thickness > 0)) return 'next element declares no wall';
  const larger = Math.max(candidate.diameter, other.diameter);
  if (!(candidate.length > 0) || candidate.length > INPUTXML_REDUCER_INFERENCE_RULE.maximumLengthOverLargerOd * larger) {
    return 'element ending there is longer than twice the larger OD';
  }
  return null;
}

function differentSize(a, b) {
  if (!(a.diameter > 0) || !(b.diameter > 0)) return false;
  const larger = Math.max(a.diameter, b.diameter);
  return Math.abs(a.diameter - b.diameter) > INPUTXML_REDUCER_INFERENCE_RULE.sizeDifferenceOverLargerOd * larger;
}

function describe(row) {
  return `${row.fromNodeId}-${row.nodeId} (${round(row.fromOuterDiameter)} to ${round(row.toOuterDiameter)})`;
}

function positive(value) {
  const number = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return null;
  if (Math.abs(number - SENTINEL) < SENTINEL_TOLERANCE || !(number > 0)) return null;
  return number;
}

function round(value) {
  return Math.round(Number(value) * 10) / 10;
}
