/**
 * A bend's code-point actions on the arc's own axes.
 *
 * CAESAR reports a bend's forces and moments at each of its stations on the
 * bend's axes there: torsion about the arc tangent, in-plane bending about
 * the bend-plane normal. LFEA solves the arc as straight chords, and a chord's
 * local x is the chord itself, half the chord's angle off the tangent at
 * either end. At a station between two chords the two sides then split the
 * same moment differently into torsion and out-of-plane bending; where torsion
 * is large they differed from CAESAR in opposite directions (BM4_L expansion
 * at the mid station 20699: -5.4% and +5.2%; docs/PRACTICAL_ANALYSIS_POLICY.md).
 *
 * So each arc chord's end action, for the code check only, is taken on the
 * arc's axes at that end: x the tangent (in the chord's direction of travel),
 * y the bend-plane normal (the axis the chord's factor set maps in-plane
 * bending to, my), z = x cross y. Element results and reports keep the
 * chord's own axes. A bend without a usable arc keeps the chord's axes.
 *
 * Measured 2026-12-09: BM4_L expansion bend ends 27 -> 44 of 44 within 1% of
 * CAESAR (worst 5.4% -> 0.5%), BM4 InputXML 36 -> 49 of 49; BM1 sustained,
 * run as CAESAR ran it, every bend end within 0.2% at CAESAR's 2018 index.
 */

/** Map elementId -> { I, J } arc axes ([x, y, z] unit vectors, global) for every arc chord. */
export function lfeaArcTangentFrames(preparation) {
  const structural = preparation.structuralPreparation;
  const positions = new Map(structural.compilation.model.nodes.map((row) => [row.nodeId, row.position]));
  const elements = new Map(structural.compilation.model.elements.map((row) => [row.elementId, row]));
  const arcs = new Map((preparation.sourcePreparation?.normalizedGeometry?.segments ?? [])
    .filter((row) => row.meta?.bendArcCentre && row.meta?.bendTangentStart && row.meta?.bendTangentEnd)
    .map((row) => [String(row.id), row.meta]));
  const frames = new Map();
  for (const binding of structural.segmentBindings) {
    if ((binding.bendChordOf ?? null) === null) continue;
    const meta = arcs.get(String(binding.bendChordOf));
    const element = elements.get(binding.elementId);
    if (!meta || !element) continue;
    const centre = vector(meta.bendArcCentre);
    const normal = unit(cross(minus(vector(meta.bendTangentStart), centre), minus(vector(meta.bendTangentEnd), centre)));
    const [from, to] = [vector(positions.get(element.nodeI)), vector(positions.get(element.nodeJ))];
    const travel = minus(to, from);
    if (!normal || !(norm(travel) > 0)) continue;
    const axesAt = (point) => {
      const tangent = unit(cross(normal, minus(point, centre)));
      if (!tangent) return null;
      const x = dot(tangent, travel) < 0 ? tangent.map((value) => -value) : tangent;
      return [x, normal, cross(x, normal)];
    };
    const [I, J] = [axesAt(from), axesAt(to)];
    if (I && J) frames.set(binding.elementId, Object.freeze({ I, J }));
  }
  return frames;
}

/** An arc chord's end actions on the arc's axes at each end (from its global end actions). */
export function lfeaArcTangentLocalActions(row, frame) {
  const onto = (axes, g) => {
    const [fx, fy, fz] = axes.map((axis) => axis[0] * g.fx + axis[1] * g.fy + axis[2] * g.fz);
    const [mx, my, mz] = axes.map((axis) => axis[0] * g.mx + axis[1] * g.my + axis[2] * g.mz);
    return { fx, fy, fz, mx, my, mz };
  };
  return { I: onto(frame.I, row.global.I), J: onto(frame.J, row.global.J) };
}

const vector = (point) => (Array.isArray(point) ? [...point] : [point.x, point.y, point.z]);
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => Math.hypot(v[0], v[1], v[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => {
  const length = norm(v);
  return length > 0 ? v.map((value) => value / length) : null;
};
