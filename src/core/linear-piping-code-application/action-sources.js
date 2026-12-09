import { deepFreeze } from '../shared-piping-model/immutable.js';
import { exactKeys, nonEmptyString } from '../shared-analysis-contract/validation.js';
import { failCodeApplication } from './contracts.js';

/**
 * Where a B31 check takes its local action from:
 *   - SINGLE_CASE {caseId}: one physical case (SUSTAINED, OCCASIONAL);
 *   - CASE_RANGE {fromCaseId, toCaseId}: toCase minus fromCase, for the range
 *     categories (DISPLACEMENT_STRESS_RANGE, EXPANSION_RANGE_ENVELOPE);
 *   - OCCASIONAL_INCREMENT {sustainedCaseId, fromCaseId, toCaseId}: an
 *     OCCASIONAL check whose occasional loads are toCase minus fromCase (a
 *     seismic combination minus its friction-free W+P1+T1 twin, CAESAR's
 *     CASE 13 - CASE 10), added to the SL of sustainedCaseId (B31.3 para.
 *     302.3.6(a), CAESAR's default absolute sum).
 */
export const SINGLE_CASE = 'SINGLE_CASE';
export const CASE_RANGE = 'CASE_RANGE';
export const OCCASIONAL_INCREMENT = 'OCCASIONAL_INCREMENT';
export const RANGE_CATEGORIES = Object.freeze([
  'DISPLACEMENT_STRESS_RANGE',
  'EXPANSION_RANGE_ENVELOPE',
]);
const SINGLE_CASE_SOURCE_KEYS = Object.freeze(['kind', 'caseId']);
const RANGE_SOURCE_KEYS = Object.freeze(['kind', 'fromCaseId', 'toCaseId']);
const OCCASIONAL_INCREMENT_SOURCE_KEYS = Object.freeze(['kind', 'sustainedCaseId', 'fromCaseId', 'toCaseId']);
const LOCAL_ACTION_FIELDS = Object.freeze(['fx', 'fy', 'fz', 'mx', 'my', 'mz']);

/** The case ids an action source reads, in the order its recovery hashes are sealed. */
export function actionSourceCaseIds(source) {
  if (source.kind === SINGLE_CASE) return [source.caseId];
  if (source.kind === OCCASIONAL_INCREMENT) return [source.sustainedCaseId, source.fromCaseId, source.toCaseId];
  return [source.fromCaseId, source.toCaseId];
}

export function canonicalActionSource(source, category, field) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    failCodeApplication(`${field}.actionSource must be a record.`, 'PIPING_B31_ACTION_SOURCE_INVALID');
  }
  if (source.kind === SINGLE_CASE) {
    exactKeys(source, SINGLE_CASE_SOURCE_KEYS, `${field}.actionSource`);
    if (RANGE_CATEGORIES.includes(category)) {
      failCodeApplication(
        `${category} requires an explicit ordered case pair.`,
        'PIPING_B31_RANGE_SOURCE_REQUIRED',
      );
    }
    return deepFreeze({
      kind: source.kind,
      caseId: nonEmptyString(source.caseId, `${field}.actionSource.caseId`),
    });
  }
  if (source.kind === CASE_RANGE) {
    exactKeys(source, RANGE_SOURCE_KEYS, `${field}.actionSource`);
    if (!RANGE_CATEGORIES.includes(category)) {
      failCodeApplication(
        'CASE_RANGE is only valid for DISPLACEMENT_STRESS_RANGE or EXPANSION_RANGE_ENVELOPE.',
        'PIPING_B31_RANGE_CATEGORY_INVALID',
      );
    }
    const { fromCaseId, toCaseId } = orderedPair(source, field);
    return deepFreeze({ kind: source.kind, fromCaseId, toCaseId });
  }
  if (source.kind === OCCASIONAL_INCREMENT) {
    exactKeys(source, OCCASIONAL_INCREMENT_SOURCE_KEYS, `${field}.actionSource`);
    if (category !== 'OCCASIONAL') {
      failCodeApplication(
        'OCCASIONAL_INCREMENT is only valid for OCCASIONAL.',
        'PIPING_B31_OCCASIONAL_INCREMENT_CATEGORY_INVALID',
      );
    }
    const sustainedCaseId = nonEmptyString(source.sustainedCaseId, `${field}.actionSource.sustainedCaseId`);
    const { fromCaseId, toCaseId } = orderedPair(source, field);
    if (sustainedCaseId === fromCaseId || sustainedCaseId === toCaseId) {
      failCodeApplication(
        'The sustained case of an occasional increment must differ from both increment cases.',
        'PIPING_B31_OCCASIONAL_INCREMENT_CASES_INVALID',
      );
    }
    return deepFreeze({ kind: source.kind, sustainedCaseId, fromCaseId, toCaseId });
  }
  failCodeApplication(`${field}.actionSource.kind is unsupported.`, 'PIPING_B31_ACTION_SOURCE_INVALID');
}

function orderedPair(source, field) {
  const fromCaseId = nonEmptyString(source.fromCaseId, `${field}.actionSource.fromCaseId`);
  const toCaseId = nonEmptyString(source.toCaseId, `${field}.actionSource.toCaseId`);
  if (fromCaseId === toCaseId) {
    failCodeApplication('Case-range endpoints must be different.', 'PIPING_B31_RANGE_CASES_IDENTICAL');
  }
  return { fromCaseId, toCaseId };
}

/** The local action at one code point (a difference for a range or increment) and the recoveries it read. */
export function resolveAction(actionSource, componentId, codePointId, caseIndex) {
  if (actionSource.kind === SINGLE_CASE) {
    const bound = requireCase(caseIndex, actionSource.caseId);
    const point = findCodePoint(bound.recovery, componentId, codePointId);
    return {
      localAction: codePointSectionAction(point),
      sourceRecoveryHashes: deepFreeze([bound.recovery.semanticHash]),
    };
  }
  const fromCase = requireCase(caseIndex, actionSource.fromCaseId);
  const toCase = requireCase(caseIndex, actionSource.toCaseId);
  if (fromCase.recovery.mechanicalModelSemanticHash !== toCase.recovery.mechanicalModelSemanticHash
    || fromCase.recovery.stiffnessStateHash !== toCase.recovery.stiffnessStateHash) {
    failCodeApplication(
      'Displacement-range cases do not share one mechanical stiffness state.',
      'PIPING_B31_RANGE_STIFFNESS_MISMATCH',
    );
  }
  const fromPoint = codePointSectionAction(findCodePoint(fromCase.recovery, componentId, codePointId));
  const toPoint = codePointSectionAction(findCodePoint(toCase.recovery, componentId, codePointId));
  const sustainedHashes = actionSource.kind === OCCASIONAL_INCREMENT
    ? [requireCase(caseIndex, actionSource.sustainedCaseId).recovery.semanticHash]
    : [];
  return {
    localAction: deepFreeze(Object.fromEntries(
      LOCAL_ACTION_FIELDS.map((field) => [field, toPoint[field] - fromPoint[field]]),
    )),
    sourceRecoveryHashes: deepFreeze([
      ...sustainedHashes,
      fromCase.recovery.semanticHash,
      toCase.recovery.semanticHash,
    ]),
  };
}

export function requireCase(caseIndex, caseId) {
  const result = caseIndex.get(caseId);
  if (!result) {
    failCodeApplication(`B31 action source references missing case ${caseId}.`, 'PIPING_B31_CASE_MISSING');
  }
  return result;
}

/**
 * A code point's action on the pipe section there, in the element's local
 * axes. A recovered end action is the joint pushing on the element (B-2.0
 * `ELEMENT_ACTION_ON_JOINT_IS_NEGATIVE_OF_REPORTED_END_ACTION`): at a J end
 * that is the section's own action, so fx is the member's tension; at an I
 * end it is minus the section's action, so an I end's signs flip. Without the
 * flip a sustained check at an I end added a compression to the pressure
 * stress as if it were a tension (BM1 50-58 I: 20.19 MPa direct stress
 * against CAESAR's 16.58). Moments and torsion enter a code check squared,
 * and range checks use |Fa| or none, so only the sustained and occasional
 * axial term changes.
 */
export function codePointSectionAction(point) {
  if (point.end === 'J') return point.local;
  if (point.end !== 'I') {
    failCodeApplication(`Code point ${point.stationId} names no element end.`, 'PIPING_B31_CODE_POINT_END_INVALID');
  }
  return deepFreeze(Object.fromEntries(LOCAL_ACTION_FIELDS.map((field) => [field, 0 - point.local[field]])));
}

export function findCodePoint(recovery, componentId, codePointId) {
  const component = recovery.componentResultants.find((row) => row.componentId === componentId);
  const point = component?.codePoints.find((row) => row.stationId === codePointId);
  if (!point) {
    failCodeApplication(
      `Recovery ${recovery.semanticHash} does not contain code point ${componentId}:${codePointId}.`,
      'PIPING_B31_CODE_POINT_MISSING',
    );
  }
  if (point.consistency !== null && point.consistency.withinTolerance !== true) {
    failCodeApplication(
      `Recovered code point ${componentId}:${codePointId} failed its B-3.4 consistency check.`,
      'PIPING_B31_CODE_POINT_INCONSISTENT',
    );
  }
  return point;
}
