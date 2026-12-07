import { semanticHash } from '../core/shared-piping-model/canonical-json.js';
import { deepFreeze } from '../core/shared-piping-model/immutable.js';

/**
 * Expansion envelope over the operating temperatures (T1, T2, T3), sealed
 * beside the per-temperature range checks it reads.
 *
 * LFEA checks each operating case minus the sustained case, as CAESAR's EXP
 * case per temperature. The envelope keeps, at each code point, the range
 * with the highest ratio and the operating case that gives it, and seals the
 * set against the published application's identity. It recalculates nothing:
 * stresses, allowables and ratios are the code engine's own. Ranges between
 * two operating cases (T2 to T3, say) are not formed; LFEA_EXPANSION_ENVELOPE
 * _PER_TEMPERATURE says so wherever the envelope is shown.
 */
export const LFEA_B31_EXPANSION_ENVELOPE_SCHEMA = 'lfea-b31-expansion-envelope/v1';
export const LFEA_EXPANSION_ENVELOPE_BASIS = 'LFEA_EXPANSION_ENVELOPE_PER_TEMPERATURE: the largest of the per-temperature ranges (each operating case minus the sustained case); ranges between operating cases are not formed. NOT ENGINEER-REVIEWED.';

/** The sealed envelope of a published application, or null with fewer than two operating cases. */
export function sealLfeaB31ExpansionEnvelope(application) {
  const ranges = (application?.results ?? []).filter((row) => row.codeResult.category === 'DISPLACEMENT_STRESS_RANGE'
    && row.actionSource.kind === 'CASE_RANGE');
  const operatingCaseIds = [...new Set(ranges.map((row) => row.actionSource.toCaseId))].sort(compare);
  if (operatingCaseIds.length < 2) return null;
  const byPoint = new Map();
  for (const row of ranges) {
    const key = `${row.codeResult.componentId}\u0000${row.codeResult.codePointId}`;
    if (!byPoint.has(key)) byPoint.set(key, []);
    byPoint.get(key).push(row);
  }
  const points = [...byPoint.values()].map((rows) => envelopePoint(rows))
    .sort((a, b) => compare(a.componentId, b.componentId) || compare(a.codePointId, b.codePointId));
  const governing = points.reduce((best, row) => (row.utilization > best.utilization ? row : best), points[0]);
  const draft = {
    schema: LFEA_B31_EXPANSION_ENVELOPE_SCHEMA,
    applicationId: application.applicationId,
    applicationSemanticHash: application.semanticHash,
    basis: LFEA_EXPANSION_ENVELOPE_BASIS,
    operatingCaseIds,
    pointCount: points.length,
    overCount: points.filter((row) => row.utilization > 1).length,
    governingCaseCounts: operatingCaseIds.map((caseId) => ({
      caseId, pointCount: points.filter((row) => row.governingCaseId === caseId).length,
    })),
    governing: {
      componentId: governing.componentId,
      codePointId: governing.codePointId,
      governingCaseId: governing.governingCaseId,
      governingCheckId: governing.governingCheckId,
      utilization: governing.utilization,
    },
    points,
    semanticHash: '',
  };
  draft.semanticHash = semanticHash(projection(draft));
  return deepFreeze(draft);
}

/** Re-accept an envelope: it must be exactly the one the application gives. */
export function requireLfeaB31ExpansionEnvelope(record, application) {
  const expected = sealLfeaB31ExpansionEnvelope(application);
  if (!record || !expected || record.schema !== LFEA_B31_EXPANSION_ENVELOPE_SCHEMA
    || record.semanticHash !== semanticHash(projection(record)) || record.semanticHash !== expected.semanticHash) {
    const error = new TypeError('The expansion envelope is not the one the published code check gives.');
    error.code = 'LFEA_B31_EXPANSION_ENVELOPE_STALE';
    throw error;
  }
  return record;
}

function envelopePoint(rows) {
  const sorted = [...rows].sort((a, b) => compare(a.actionSource.toCaseId, b.actionSource.toCaseId));
  const top = sorted.reduce((best, row) => (row.codeResult.utilization > best.codeResult.utilization ? row : best), sorted[0]);
  return {
    componentId: top.codeResult.componentId,
    codePointId: top.codeResult.codePointId,
    fromCaseId: top.actionSource.fromCaseId,
    governingCaseId: top.actionSource.toCaseId,
    governingCheckId: top.checkId,
    calculatedStress: top.codeResult.calculatedStress,
    allowableStress: top.codeResult.allowableStress,
    utilization: top.codeResult.utilization,
    ranges: sorted.map((row) => ({
      checkId: row.checkId,
      toCaseId: row.actionSource.toCaseId,
      calculatedStress: row.codeResult.calculatedStress,
      utilization: row.codeResult.utilization,
    })),
  };
}

function projection(record) {
  const { semanticHash: _hash, ...rest } = record;
  return rest;
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
