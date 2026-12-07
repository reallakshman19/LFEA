import {
  caseRecord,
  loadLedgerRow,
  safePhysicalId,
  sourceEvidence,
} from './inputxml-linear-physical-case-builders.js';
import { elementAuthorityError } from './inputxml-linear-element-authority-support.js';

/**
 * CAESAR's uniform loads in g (U1, U2, U3, ...; ACCDB INPUT_UNIFORM) as
 * equivalent static loads, and the cases that carry them.
 *
 * Each vector is a multiple of the element's own weight, the weight the W
 * case carries (pipe, contents and insulation, or a rigid's weight), acting
 * along the vector: 0.16 g in X is a load in +X of 0.16 times the weight on
 * every element the model gives it to. No dynamic amplification beyond the
 * declared factor.
 *
 * Cases, none selected by default:
 *   - Un alone (role UNIFORM_LOAD), solved like any case with that load alone;
 *   - the operating combinations W+P1+T1 +/- Uh +/- Uv: each vector mostly
 *     along the vertical (Y) axis paired with each other vector, both senses,
 *     solved as cases of their own (each its own contact and friction state).
 *     That is the pairing the large CAESAR export's CASE 13-20 use (seismic in
 *     X with Y, Z with Y); the ACCDB stores no load-case list, so the pairing
 *     is an LFEA default, labelled LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT.
 * With no vertical vector, each vector pairs with nothing: W+P1+T1 +/- Un.
 * Without pressure the base is W+T1; without T1, no combination is built.
 *
 * The combinations are solved without support friction (owner decision,
 * 2026-12-07; LFEA_UNIFORM_LOAD_FRICTION_FREE): CAESAR ran the large export's
 * CASE 13-20 so (none of its +Y-only supports carries a sideways load there),
 * and friction is not relied on under seismic load. Un alone carries no
 * friction either: friction acts in weight cases (support-friction.js).
 *
 * With the combinations comes their twin: W+P1+T1 (or W+T1) again, also
 * without friction (CAESAR's CASE 10). The occasional check takes each
 * combination minus this twin as the seismic increment, CAESAR's pairing
 * (CASE 13 - CASE 10); LFEA_OCCASIONAL_FRICTION_FREE_TWIN.
 */
export const LFEA_UNIFORM_LOAD_SOURCE = 'LFEA_UNIFORM_G_LOADS_FROM_CAESAR';
export const LFEA_UNIFORM_LOAD_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA uniform loads: g times element weight, equivalent static)';
export const LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT = 'LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT';
export const LFEA_UNIFORM_LOAD_LIMITATION = 'LFEA_UNIFORM_G_LOAD_EQUIVALENT_STATIC';
export const UNIFORM_LOAD_CASE_ROLE = 'UNIFORM_LOAD';
export const UNIFORM_OPERATING_CASE_ROLES = Object.freeze({
  withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_UNIFORM',
  withoutPressure: 'WEIGHT_TEMPERATURE_UNIFORM',
});
export const LFEA_UNIFORM_LOAD_FRICTION_FREE = 'LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE';
export const LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA: uniform-load cases solved without support friction, as CAESAR ran them)';

export const UNIFORM_TWIN_CASE_ROLES = Object.freeze({
  withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_NO_FRICTION',
  withoutPressure: 'WEIGHT_TEMPERATURE_NO_FRICTION',
});
export const LFEA_OCCASIONAL_FRICTION_FREE_TWIN = 'LFEA_OCCASIONAL_FRICTION_FREE_TWIN';

/** True for an operating combination with uniform loads (solved without support friction). */
export function isUniformLoadOperatingRole(caseRole) {
  return Object.values(UNIFORM_OPERATING_CASE_ROLES).includes(caseRole);
}

/** True for the combinations' friction-free W+P1+T1 (or W+T1) twin. */
export function isUniformTwinRole(caseRole) {
  return Object.values(UNIFORM_TWIN_CASE_ROLES).includes(caseRole);
}

/** True for every case solved without friction for the seismic check: the combinations and their twin. */
export function isUniformLoadFrictionFreeRole(caseRole) {
  return isUniformLoadOperatingRole(caseRole) || isUniformTwinRole(caseRole);
}
const PLUS = 'P';
const MINUS = 'M';

/** Primitive id of vector n on an element, in the given sense. */
export function uniformPrimitiveId(elementId, vector, sense) {
  return `${elementId}-U${vector}${sense === MINUS ? MINUS : ''}`;
}

/** Vector number and sign of a uniform-load primitive on that element, or null. */
export function uniformPrimitiveSense(primitiveId, elementId) {
  const match = String(primitiveId).match(/-U(\d+)(M?)$/u);
  if (match === null || String(primitiveId) !== uniformPrimitiveId(elementId, Number(match[1]), match[2] || PLUS)) return null;
  return { vector: Number(match[1]), sign: match[2] === MINUS ? -1 : 1 };
}

/** One segment's uniform-load primitives (each vector, both senses) and its ledger row. */
export function collectUniformLoadPrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger }) {
  const authority = sourceLoad.uniform;
  if (authority === undefined) return;
  const ids = [];
  for (const row of authority.vectors) {
    for (const sense of [PLUS, MINUS]) {
      const primitive = uniformPrimitive(segmentBinding, authority, row, sense, prepared);
      const key = `${row.vector}${sense}`;
      if (!primitives.uniform.has(key)) primitives.uniform.set(key, []);
      primitives.uniform.get(key).push(primitive);
      ids.push(primitive.primitiveId);
    }
    primitives.uniformVectors.set(row.vector, { vector: row.vector, x: row.x, y: row.y, z: row.z });
  }
  ledger.push(loadLedgerRow({
    ledgerId: `IXLOAD:UNIFORM:${safePhysicalId(segmentBinding.segmentId)}`,
    sourceKind: 'UNIFORM_G_LOAD', sourceFeatureId: sourceLoad.sourceFeatureId,
    segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
    disposition: 'COMPILED_WITH_DECLARED_LIMITATION',
    primitiveIds: ids,
    limitationCode: LFEA_UNIFORM_LOAD_LIMITATION,
    evidence: {
      authoritySemanticHash: authority.semanticHash,
      unit: authority.unit,
      vectors: authority.vectors,
      weightPerLength: authority.weightPerLength,
      sourceId: LFEA_UNIFORM_LOAD_SOURCE,
      reviewer: LFEA_UNIFORM_LOAD_REVIEWER,
    },
  }));
}

/** Append the Un-alone cases and the operating combinations. */
export function appendUniformLoadCases({ cases, structural, loadCaseProfile, modelReference, primitives }) {
  const vectors = [...primitives.uniformVectors.values()].sort((left, right) => left.vector - right.vector);
  if (vectors.length === 0) return;
  const of = (vector, sense) => primitives.uniform.get(`${vector}${sense}`) ?? [];
  for (const row of vectors) {
    cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: `U${row.vector}`, caseRole: UNIFORM_LOAD_CASE_ROLE,
      primitives: of(row.vector, PLUS),
      loadCaseClass: 'EQUIVALENT_STATIC', label: `U${row.vector}`,
      description: `Uniform load U${row.vector} alone: ${describe(row)} times each element's weight `
        + `(pipe, contents, insulation), from the model (${LFEA_UNIFORM_LOAD_SOURCE}, ${LFEA_UNIFORM_LOAD_REVIEWER}).`,
    }));
  }
  const base = operatingBase(cases, primitives);
  if (base === null) return;
  cases.push(caseRecord({
    structural, loadCaseProfile, modelReference,
    caseToken: `${base.token}.NF`, caseRole: base.twinRole,
    primitives: base.primitives,
    loadCaseClass: 'MIXED_PHYSICAL', label: `${base.label} (no friction)`,
    description: `${base.label} solved without support friction, the base the occasional check subtracts from each `
      + `operating combination with uniform loads (CAESAR's CASE 10 for its CASE 13-20; ${LFEA_OCCASIONAL_FRICTION_FREE_TWIN}, `
      + `${LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER}).`,
  }));
  for (const pair of uniformPairs(vectors)) {
    for (const senses of senseCombinations(pair.length)) {
      const terms = pair.map((row, index) => ({ row, sense: senses[index] }));
      const token = terms.map(({ row, sense }) => `${sense}U${row.vector}`).join('.');
      const signed = terms.map(({ row, sense }) => `${sense === PLUS ? '+' : '-'}U${row.vector}`).join('');
      cases.push(caseRecord({
        structural, loadCaseProfile, modelReference,
        caseToken: `${base.token}.${token}`, caseRole: base.role,
        primitives: [...base.primitives, ...terms.flatMap(({ row, sense }) => of(row.vector, sense))],
        loadCaseClass: 'MIXED_PHYSICAL', label: `${base.label}${signed}`,
        description: `Operating with uniform loads: ${base.label}${signed}, `
          + `${terms.map(({ row, sense }) => `${sense === PLUS ? '' : 'minus '}U${row.vector} (${describe(row)})`).join(' and ')} `
          + `times each element's weight (${LFEA_UNIFORM_LOAD_SOURCE}, ${LFEA_UNIFORM_LOAD_REVIEWER}). `
          + `Pairing: each vertical vector with each other vector, both senses (${LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT}). `
          + `Solved without support friction, as CAESAR ran its seismic cases (${LFEA_UNIFORM_LOAD_FRICTION_FREE}, ${LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER}).`,
      }));
    }
  }
}

/** Each vertical vector with each other one; with no vertical vector, each alone. */
export function uniformPairs(vectors) {
  const vertical = vectors.filter(isVertical);
  const other = vectors.filter((row) => !isVertical(row));
  if (vertical.length === 0) return other.map((row) => [row]);
  if (other.length === 0) return vertical.map((row) => [row]);
  return other.flatMap((h) => vertical.map((v) => [h, v].sort((left, right) => left.vector - right.vector)));
}

function isVertical(row) {
  return Math.abs(row.y) > Math.abs(row.x) && Math.abs(row.y) > Math.abs(row.z);
}

function senseCombinations(count) {
  if (count === 1) return [[PLUS], [MINUS]];
  // CAESAR's order: ++, --, +-, -+.
  return [[PLUS, PLUS], [MINUS, MINUS], [PLUS, MINUS], [MINUS, PLUS]];
}

/** The W+P1+T1 (or W+T1) case's own primitives, where that case is built. */
function operatingBase(cases, primitives) {
  if (cases.some((row) => row.caseRole === 'WEIGHT_PRESSURE_TEMPERATURE')) {
    return {
      token: 'WPT', label: 'W+P1+T1', role: UNIFORM_OPERATING_CASE_ROLES.withPressure, twinRole: UNIFORM_TWIN_CASE_ROLES.withPressure,
      primitives: [...primitives.gravity, ...primitives.pressure, ...primitives.thermal],
    };
  }
  if (cases.some((row) => row.caseRole === 'WEIGHT_TEMPERATURE')) {
    return {
      token: 'WT', label: 'W+T1', role: UNIFORM_OPERATING_CASE_ROLES.withoutPressure, twinRole: UNIFORM_TWIN_CASE_ROLES.withoutPressure,
      primitives: [...primitives.gravity, ...primitives.thermal],
    };
  }
  return null;
}

function describe(row) {
  return ['x', 'y', 'z'].filter((axis) => row[axis] !== 0)
    .map((axis) => `${Number(row[axis].toPrecision(6))} g in ${axis.toUpperCase()}`).join(', ');
}

function uniformPrimitive(binding, authority, row, sense, prepared) {
  const scale = authority.weightPerLength * (sense === MINUS ? -1 : 1);
  // No negative zero: a component the vector does not have is 0 in either sense.
  const component = (value) => (value * scale === 0 ? 0 : value * scale);
  const intensity = Object.freeze({ fx: component(row.x), fy: component(row.y), fz: component(row.z) });
  return Object.freeze({
    schema: 'fea-linear-load-primitive/v1',
    primitiveId: uniformPrimitiveId(binding.elementId, row.vector, sense),
    kind: 'DISTRIBUTED_LOAD',
    sourceEvidence: sourceEvidence({
      sourceId: authority.sourceEvidence.sourceId,
      sourceRevision: prepared.semanticHash,
      authoritySemanticHash: authority.semanticHash,
      vector: row.vector,
      sense,
    }),
    elementId: binding.elementId,
    basis: 'GLOBAL',
    variation: 'UNIFORM',
    startIntensity: intensity,
    endIntensity: intensity,
    units: { distributedForce: 'N/m', length: 'm' },
  });
}

/**
 * The acceleration, in g along global axes, a reducer weighs itself under in
 * this case, where the case puts a uniform load (U1, U2, ...) on it: gravity
 * (0, -1, 0) where the element carries its weight, plus each uniform vector
 * in its sense. A reducer replaces every line load on it with its own
 * condensed weight (reducer-condensation-augmentation.js), so a uniform load
 * reaches it only this way. Undefined where the case puts no uniform load on
 * the reducer: the condensation then takes gravity alone, exactly as before.
 * Called by inputxml-linear-element-authorities.js for each reducer.
 */
export function reducerUniformAccelerationG(distributedLoads, elementId, structural, sourcePreparation) {
  const loads = distributedLoads ?? [];
  const senses = loads.map((row) => uniformPrimitiveSense(row.primitiveId, elementId)).filter((row) => row !== null);
  if (senses.length === 0) return undefined;
  const binding = structural.segmentBindings.find((row) => row.elementId === elementId);
  const segmentId = String(binding?.sourceSegmentId ?? binding?.segmentId);
  const uniform = sourcePreparation.loadBindings.find((row) => row.segmentId === segmentId)?.uniform;
  const weight = loads.some((row) => row.primitiveId === `${elementId}-W` || row.primitiveId === `${elementId}-WW`);
  const acceleration = weight ? [0, -1, 0] : [0, 0, 0];
  for (const { vector, sign } of senses) {
    const row = uniform?.vectors.find((entry) => entry.vector === vector);
    if (row === undefined) {
      throw elementAuthorityError('INPUTXML_REDUCER_UNIFORM_LOAD_UNRESOLVED',
        `Reducer ${elementId} carries uniform load U${vector} but its load binding declares no such vector.`);
    }
    acceleration[0] += sign * row.x;
    acceleration[1] += sign * row.y;
    acceleration[2] += sign * row.z;
  }
  return acceleration;
}
