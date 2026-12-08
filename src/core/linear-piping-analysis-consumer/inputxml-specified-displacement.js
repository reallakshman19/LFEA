import { isCaesarUnsetSentinel } from '../geometry/adapters/caesar-unset-sentinel.js';
import {
  DISCLOSED_GENERIC_ANALYZER_APPROXIMATION_PROFILE as APPROXIMATE,
  STRICT_INPUTXML_LINEAR_STATIC_PROFILE as STRICT,
  approximationDisposition,
  inactiveDisposition,
  invalidDisposition,
  unsupportedDisposition,
} from './inputxml-model-health-profile.js';

/**
 * CAESAR specified displacements (InputXML DISPLACEMENTS, ACCDB INPUT_DISPLMNT),
 * practical analysis (docs/PRACTICAL_ANALYSIS_POLICY.md).
 *
 * In CAESAR a DOF given a value in any displacement vector is held -- that is
 * how an equipment nozzle anchors a line -- and moved by the vector the load
 * case names; a vector that leaves it blank holds it at zero. CAESAR's
 * operating cases are W+D1+T1+P1, W+D2+T2+P1 and W+D3+T3+P1, so here every
 * specified DOF is held in every case and moved by vector 1 (D1) in the T1
 * cases, vector 2 in the T2 case and vector 3 in the T3 case; vectors 4-9
 * pair with temperatures LFEA does not run and are counted, not applied. A
 * DOF left unset in every vector is free, as in CAESAR. Lengths are in the
 * source's raw length unit (`lengthToSi`, metres per unit: an ACCDB's stay in
 * the file's unit, not the metres its coordinates were converted to);
 * rotations in degrees.
 */
export const LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1 = 'LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1';
/** The movements of vectors 2 and 3, applied in the T2 and T3 cases (inputxml-linear-displacement-loads.js). */
export const LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3 = 'LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3';
/** The vectors a case applies: Dn moves with Tn. */
export const APPLIED_DISPLACEMENT_VECTORS = Object.freeze([1, 2, 3]);
/** A record naming a node the model does not have (left over from an edit): listed, not applied. */
export const LFEA_DISPLACEMENT_NODE_ABSENT_IGNORED = 'LFEA_DISPLACEMENT_NODE_ABSENT_IGNORED';

const AXES = Object.freeze([
  ['UX', 'DX', 'LENGTH'], ['UY', 'DY', 'LENGTH'], ['UZ', 'DZ', 'LENGTH'],
  ['RX', 'RX', 'ROTATION'], ['RY', 'RY', 'ROTATION'], ['RZ', 'RZ', 'ROTATION'],
]);

export function classifySpecifiedDisplacement(feature, lengthToSi, modelNodeIds) {
  const nodeId = nodeOf(feature.rawAttributes);
  const nodeAbsent = nodeId !== null && !modelNodeIds.has(nodeId);
  const unitsResolvable = typeof lengthToSi === 'number' && Number.isFinite(lengthToSi);
  const vectors = (feature.vectors ?? []).map((vector) => ({ number: numberOf(vector, 'NUMBER'), vector }));
  const heldDofs = [];
  const values = Object.fromEntries(APPLIED_DISPLACEMENT_VECTORS.map((number) => [number, {}]));
  for (const [dof, attribute, kind] of AXES) {
    const given = vectors.filter((row) => numberOf(row.vector, attribute) !== null);
    if (given.length === 0) continue;
    heldDofs.push(dof);
    for (const number of APPLIED_DISPLACEMENT_VECTORS) {
      const value = numberOf(vectors.find((row) => row.number === number)?.vector, attribute);
      values[number][dof] = value === null ? 0 : kind === 'LENGTH'
        ? (unitsResolvable ? value * lengthToSi : null)
        : value * Math.PI / 180;
    }
  }
  return Object.freeze({
    kind: 'DISPLACEMENTS',
    nodeId,
    nodeAbsent,
    heldDofs: Object.freeze(heldDofs),
    d1Values: Object.freeze(values[1]),
    d2Values: Object.freeze(values[2]),
    d3Values: Object.freeze(values[3]),
    otherVectorsWithValues: vectors.filter((row) => !APPLIED_DISPLACEMENT_VECTORS.includes(row.number)
      && AXES.some(([, attribute]) => numberOf(row.vector, attribute) !== null)).length,
    unitsResolvable,
  });
}

export function specifiedDisplacementActive(classification) {
  return classification.nodeId !== null && classification.heldDofs.length > 0;
}

export function specifiedDisplacementDispositions(classification) {
  if (!specifiedDisplacementActive(classification)) return both(inactiveDisposition());
  if (classification.nodeAbsent) return both(approximationDisposition(LFEA_DISPLACEMENT_NODE_ABSENT_IGNORED));
  if (!classification.unitsResolvable) return both(invalidDisposition('MODEL_DISPLACEMENT_UNITS_UNRESOLVED'));
  return Object.freeze({
    [STRICT]: unsupportedDisposition('MODEL_DISPLACEMENT_UNSUPPORTED'),
    [APPROXIMATE]: approximationDisposition(LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1),
  });
}

function nodeOf(attributes) {
  const value = numberOf(attributes, 'NODE_NUM') ?? numberOf(attributes, 'NODE');
  return value === null ? null : String(value);
}

function numberOf(attributes, name) {
  if (!attributes) return null;
  const key = Object.keys(attributes).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  if (key === undefined) return null;
  const text = String(attributes[key] ?? '').trim();
  if (text === '') return null;
  const number = Number(text);
  if (!Number.isFinite(number) || isCaesarUnsetSentinel(number)) return null;
  return number;
}

function both(disposition) {
  return Object.freeze({ [STRICT]: disposition, [APPROXIMATE]: disposition });
}
