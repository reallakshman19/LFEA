/**
 * The cosines and values of a UXML support's CAESAR restraint records,
 * resolved against the pipe they sit on (CAESAR axes, Y up).
 */
import { UxmlImportError } from './uxml-reader.js';

const UNSET = '-1.010100';
const f = (value) => Number(value).toFixed(6);
const AXES = Object.freeze({ X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] });
const norm = (v) => { const m = Math.hypot(v.x, v.y, v.z); return { x: v.x / m, y: v.y / m, z: v.z / m }; };
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/**
 * A vector as CAESAR writes a restraint: the axis it acts on (the largest
 * cosine), the cosines with that one positive, and the sign the vector had
 * along it (the + or - of a one-way type). Skewed when it is off the axis.
 */
function onAxis(v) {
  const c = [v.x, v.y, v.z];
  const i = c.reduce((best, value, k) => (Math.abs(value) > Math.abs(c[best]) ? k : best), 0);
  const sign = c[i] < 0 ? -1 : 1;
  const skew = c.some((value, k) => k !== i && Math.abs(value) > 1e-6);
  return { axis: 'XYZ'[i], sign, cosines: skew ? c.map((value) => value * sign) : AXES['XYZ'[i]], skew };
}

/**
 * CAESAR writes each restraint with its resolved axis, and LFEA reads the
 * axis from the cosines: a guide is horizontal and square to the pipe, a
 * limit stop along it. A guide on a vertical pipe holds both horizontal
 * axes, written as two-way X and Z.
 */
export function withDirection(record, axis, node, notes) {
  if (record.label === 'ANC') return [{ label: 'ANC', cosines: [0, 0, 0] }];
  const d = norm(axis);
  if (record.frame === 'GLOBAL') {
    const { axis: letter, sign, cosines, skew } = onAxis(record.vector);
    if (skew) notes.push(`Support at node ${node} is skewed (${cosines.map((c) => c.toFixed(3)).join(', ')}); LFEA solves a skewed support only with a stiffness.`);
    return [{ label: record.oneWay ? `${sign > 0 ? '+' : '-'}${letter}` : letter, cosines }];
  }
  if (record.pipeDirection === 'AXIAL') return [{ label: 'LIM', cosines: [d.x, d.y, d.z] }];
  const g = Math.hypot(d.z, d.x);
  let radial;
  if (record.reference) {
    const r = record.reference;
    const dot = r.x * d.x + r.y * d.y + r.z * d.z;
    const v = { x: r.x - dot * d.x, y: r.y - dot * d.y, z: r.z - dot * d.z };
    if (Math.hypot(v.x, v.y, v.z) < 1e-9) throw new UxmlImportError('UXML_SUPPORT_NOT_SUPPORTED', `Support at node ${node}: its lateral reference lies along the pipe.`);
    radial = norm(v);
  } else if (g < 1e-6) {
    if (record.pipeDirection === 'LATERAL_2') throw new UxmlImportError('UXML_SUPPORT_NOT_SUPPORTED', `Support at node ${node}: LATERAL_2 on a vertical pipe needs a reference direction.`);
    notes.push(`Guide at node ${node} is on a vertical pipe: written as two-way X and Z.`);
    return [{ label: 'X', cosines: AXES.X }, { label: 'Z', cosines: AXES.Z }];
  } else {
    radial = { x: d.z / g, y: 0, z: -d.x / g };
  }
  const v = record.pipeDirection === 'LATERAL_2' ? norm(cross(d, radial)) : radial;
  if (Math.abs(v.y) < 1e-9 && g > 1e-6) return [{ label: 'GUI', cosines: [d.z / g, 0, -d.x / g] }];
  return withDirection({ frame: 'GLOBAL', vector: v, oneWay: false }, axis, node, notes);
}

/** STIFFNESS, GAP and FRIC_COEF of a restraint (stiffness N/mm -> the file's N/cm). */
export const restraintValues = (r) => [
  ['STIFFNESS', r.stiffnessNPerMm === null || r.stiffnessNPerMm === undefined ? UNSET : f(r.stiffnessNPerMm * 10)],
  ['GAP', r.gapMm ? f(r.gapMm) : UNSET],
  ['FRIC_COEF', r.friction ? f(r.friction) : UNSET],
];
