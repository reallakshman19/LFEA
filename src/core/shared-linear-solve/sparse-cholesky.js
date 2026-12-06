import { LinearSolvePrimitiveError } from './errors.js';

/**
 * Sparse Cholesky, L L^T = A, for a symmetric matrix stored as its lower
 * triangle by rows (`rows[i]` maps column j <= i to A[i][j], ascending).
 *
 * Every entry of L is computed exactly as the original row-by-row algorithm
 * computed it (same operations, same order), so factors and solutions are
 * bitwise unchanged. What changed (2026-12-06) is which work is skipped:
 *
 * - The factorization visits, in row i, only the columns j where L[i][j] can
 *   be non-zero: the row's pattern in the elimination tree (`rowPattern`).
 *   At every other column the original subtracted nothing from a zero and
 *   stored nothing. It visited all j <= i, which is O(n^2) per factorization.
 * - The back substitution walks each column's entries below the diagonal
 *   (indexed once per factor) instead of probing every row below it, which
 *   was O(n^2) per solve. The condition estimate solves up to 50 times per
 *   factorization; on a 4,000-DOF model these probes were two thirds of a
 *   whole governed solve.
 *
 * scripts/lfea-sparse-cholesky-identity-check.mjs holds both against the
 * original algorithm, bit for bit.
 */
export function sparseCholeskyFactorize(matrix, pivotTolerance) {
  const { size, rows } = matrix;
  const factorRows = Array.from({ length: size }, () => new Map());
  const pivots = [];
  const parent = eliminationTree(size, rows);
  const flag = new Int32Array(size).fill(-1);
  for (let i = 0; i < size; i += 1) {
    const li = factorRows[i];
    for (const j of rowPattern(rows[i], i, parent, flag)) {
      let value = rows[i].get(j) ?? 0;
      const lj = factorRows[j];
      for (const [k, likValue] of li) {
        if (k >= j) continue;
        const ljk = lj.get(k);
        if (ljk !== undefined) value -= likValue * ljk;
      }
      if (i === j) {
        if (!(value > pivotTolerance)) {
          throw new LinearSolvePrimitiveError(
            `Cholesky pivot ${value} at row ${i} does not exceed tolerance ${pivotTolerance}`,
            'NON_POSITIVE_PIVOT',
            { row: i, value, pivotTolerance },
          );
        }
        li.set(i, Math.sqrt(value));
        pivots.push(value);
      } else if (value !== 0) {
        li.set(j, value / lj.get(j));
      }
    }
  }
  return Object.freeze({ size, L: Object.freeze(factorRows.map((row) => Object.freeze(row))), pivots: Object.freeze(pivots) });
}

export function sparseCholeskySolve(factor, rightHandSide) {
  const { size, L } = factor;
  const y = new Array(size).fill(0);
  for (let i = 0; i < size; i += 1) {
    let value = rightHandSide[i];
    for (const [k, lik] of L[i]) if (k < i) value -= lik * y[k];
    y[i] = value / L[i].get(i);
  }
  const below = columnsBelowDiagonal(factor);
  const x = new Array(size).fill(0);
  for (let i = size - 1; i >= 0; i -= 1) {
    let value = y[i];
    const column = below[i];
    for (let entry = 0; entry < column.length; entry += 2) value -= column[entry + 1] * x[column[entry]];
    x[i] = value / L[i].get(i);
  }
  return x;
}

/**
 * The elimination tree of A: parent[j] is the first row below j whose factor
 * row reaches column j (-1 for a root). Liu's algorithm with path compression.
 */
function eliminationTree(size, rows) {
  const parent = new Int32Array(size).fill(-1);
  const ancestor = new Int32Array(size).fill(-1);
  for (let i = 0; i < size; i += 1) {
    for (const j of rows[i].keys()) {
      for (let node = j; node !== -1 && node < i;) {
        const next = ancestor[node];
        ancestor[node] = i;
        if (next === -1) parent[node] = i;
        node = next;
      }
    }
  }
  return parent;
}

/**
 * Columns j <= i where row i of L can be non-zero, ascending, the diagonal
 * last: every j reached from A's row i by walking up the elimination tree.
 * Any other column has no A entry and shares no factor entry with row i, so
 * the original algorithm computed exactly zero there and stored nothing.
 */
function rowPattern(row, i, parent, flag) {
  const pattern = [];
  flag[i] = i;
  for (const j of row.keys()) {
    for (let node = j; node < i && flag[node] !== i; node = parent[node]) {
      flag[node] = i;
      pattern.push(node);
    }
  }
  pattern.sort((left, right) => left - right);
  pattern.push(i);
  return pattern;
}

const columnIndex = new WeakMap();

/** For each column i, its entries below the diagonal as [row, value, row, value, ...], rows ascending. */
function columnsBelowDiagonal(factor) {
  let below = columnIndex.get(factor);
  if (below !== undefined) return below;
  below = Array.from({ length: factor.size }, () => []);
  factor.L.forEach((row, rowIndex) => {
    for (const [k, value] of row) if (k < rowIndex) below[k].push(rowIndex, value);
  });
  columnIndex.set(factor, below);
  return below;
}
