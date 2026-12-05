import { supportReadings } from './contact-reactions.js';

/**
 * The secant iteration on CAESAR's friction law, for one case
 * (support-friction.js): the law, the springs that stand for it in a solve, a
 * solve's readings at each support, and Anderson's acceleration of the slides.
 */
/** CAESAR's default friction stiffness, 1,000,000 lb/in, in N/m. */
export const LFEA_SUPPORT_FRICTION_STIFFNESS = 1e6 * 4.4482216152605 / 0.0254;
const kF = LFEA_SUPPORT_FRICTION_STIFFNESS;
const AXES = Object.freeze(['UX', 'UY', 'UZ']);
/** Anderson's acceleration: how many past solves it combines, and its least-squares regularisation. */
const ANDERSON_DEPTH = 4;
const ANDERSON_REGULARISATION = 1e-10;

/** The friction force on the pipe at movement u, for capacity μN. */
export function law(u, capacityN) {
  const moved = norm(u);
  return kF * moved <= capacityN ? scale(u, -kF) : scale(u, -capacityN / moved);
}

/**
 * The solver inputs for every support at its point z: the spring through
 * zero that the law gives at z, min(k_f, μN/|z|), in every direction of the
 * support's sliding plane. Sticking (k_f|z| <= μN) it is the law itself; past
 * that it carries μN at |z| and lies above the law's energy everywhere else,
 * so with N fixed a solve never raises the energy and cannot swing a support
 * from side to side. A support with no normal force carries nothing.
 */
export function frictionInputs(point) {
  const supportSprings = [];
  for (const { support, z, capacityN } of point) {
    if (!(capacityN > 0)) continue;
    const moved = norm(z);
    const stiffness = kF * moved <= capacityN ? kF : capacityN / moved;
    for (const dof of support.dofs) {
      supportSprings.push({
        constraintId: `LFEA-FRICTION-${support.nodeId}-${dof}`, nodeId: support.nodeId, direction: axis(dof), stiffness,
      });
    }
  }
  return { supportForces: [], supportSprings };
}

/** Per support: normal forces and capacity, the friction force carried, and the movement. */
export function measure(supports, execution, constraints) {
  const { own, displacements } = supportReadings(execution, constraints);
  return supports.map((support) => {
    const normals = support.restraints.map((restraint) => {
      const value = own(`${restraint.nodeId}:${restraint.dof}`);
      const push = restraint.side === null ? Math.abs(value) : Math.max(0, -value * restraint.side);
      return { restraint, normalN: push };
    });
    const keys = support.dofs.map((dof) => `${support.nodeId}:${dof}`);
    return {
      support,
      normals,
      capacityN: normals.reduce((sum, row) => sum + row.restraint.mu * row.normalN, 0),
      carried: keys.map(own),
      slide: keys.map((key) => displacements.get(key) ?? 0),
    };
  });
}

/**
 * The secant iteration converges linearly, and its slowest part is often
 * several supports settling together (one ending just sticking, its
 * neighbours sliding a little less each solve). Anderson's acceleration
 * takes the next point as the combination of the last few solves' slides
 * whose changes best cancel: on a linear approach it finds the limit in a few
 * solves. `history` holds, oldest first, each solve's point and slides,
 * flattened over the supports, and the next point's slides are returned. The
 * fit weighs each support's misses by `weights` (its spring stiffness, so in
 * force, as convergence is judged): in metres, supports sliding tens of
 * millimetres would decide it and one settling at a fraction of a
 * millimetre would get an arbitrary point. It is only a prediction:
 * convergence is always judged on a solve's own forces.
 */
export function andersonSlides(history, weights) {
  const window = history.slice(-(ANDERSON_DEPTH + 1));
  const last = window[window.length - 1];
  if (window.length < 2) return last.slides;
  const misses = window.map((row) => subtract(row.slides, row.point).map((value, index) => value * weights[index]));
  const missChanges = [];
  const slideChanges = [];
  for (let index = 1; index < window.length; index += 1) {
    missChanges.push(subtract(misses[index], misses[index - 1]));
    slideChanges.push(subtract(window[index].slides, window[index - 1].slides));
  }
  const matrix = missChanges.map((left) => missChanges.map((right) => dot(left, right)));
  const largest = Math.max(...matrix.map((row, index) => row[index]));
  if (!(largest > 0)) return last.slides;
  matrix.forEach((row, index) => { row[index] += ANDERSON_REGULARISATION * largest; });
  const mix = solveSmall(matrix, missChanges.map((column) => dot(column, misses[misses.length - 1])));
  if (mix === null) return last.slides;
  return last.slides.map((value, index) => value - slideChanges.reduce((sum, column, k) => sum + mix[k] * column[index], 0));
}

/**
 * The next point of one support from its last two solves, decided as if it
 * stood alone: its movement is taken as s = a + bF in its own friction force
 * F, with the compliance b and free movement a read from the two solves.
 * Held still it would need |a|/b: within μN it sticks (z = 0), beyond it
 * slides to a - bμN along a. Used where acceleration would carry a support
 * across zero, which happens to one settling at the edge of sticking. Null
 * if the two solves do not show a positive compliance.
 */
export function standAlonePoint(before, now) {
  const forceChange = subtract(now.carried, before.carried);
  const square = dot(forceChange, forceChange);
  const compliance = square > 0 ? dot(subtract(now.slide, before.slide), forceChange) / square : 0;
  if (!(compliance > 0)) return null;
  const free = subtract(now.slide, scale(now.carried, compliance));
  const reach = norm(free);
  const slack = compliance * now.capacityN;
  return reach <= slack ? free.map(() => 0) : scale(free, (reach - slack) / reach);
}

/** Gaussian elimination with partial pivoting, for the few unknowns above; null if singular. */
function solveSmall(matrix, rhs) {
  const rows = matrix.map((row, index) => [...row, rhs[index]]);
  const size = rows.length;
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    if (!(Math.abs(rows[pivot][column]) > 0)) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    for (let row = column + 1; row < size; row += 1) {
      const factor = rows[row][column] / rows[column][column];
      for (let k = column; k <= size; k += 1) rows[row][k] -= factor * rows[column][k];
    }
  }
  const solution = new Array(size).fill(0);
  for (let row = size - 1; row >= 0; row -= 1) {
    let sum = rows[row][size];
    for (let k = row + 1; k < size; k += 1) sum -= rows[row][k] * solution[k];
    solution[row] = sum / rows[row][row];
  }
  return solution.every(Number.isFinite) ? solution : null;
}

function axis(dof) { return AXES.map((name) => (name === dof ? 1 : 0)); }
export function norm(vector) { return Math.sqrt(dot(vector, vector)); }
function dot(left, right) { return left.reduce((sum, value, index) => sum + value * right[index], 0); }
function scale(vector, factor) { return vector.map((value) => value * factor); }
export function subtract(left, right) { return left.map((value, index) => value - right[index]); }
