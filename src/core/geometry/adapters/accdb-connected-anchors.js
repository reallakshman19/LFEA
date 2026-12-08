import { accdbRestraintTypeCorrespondence } from './accdb-restraint-type-correspondence.js';
import { accdbLengthToMetres } from './accdb-unit-system.js';

/**
 * CAESAR ties a nozzle to a vessel model, or one pipe to another, with an
 * anchor whose CNODE names the node it holds to, normally at the same point.
 * A rigid anchor between two coincident nodes is a rigid joint: the two are
 * one node. Such anchors are joined here, on the tables every ACCDB reader
 * takes, so the geometry adapter and the model-health source see one model:
 *   - the restraint's own node keeps its number (CAESAR reports the anchor
 *     there), and the connected node's number is replaced by it on every
 *     element, SIF and other restraint row;
 *   - the anchor row is dropped. Its force is internal to the joint; CAESAR
 *     still lists it among the restraint loads.
 * Labelled default LFEA_CONNECTED_ANCHOR_AS_RIGID_JOINT, NOT ENGINEER-REVIEWED.
 * Any other CNODE restraint (a guide or directional stop, a spring anchor, two
 * nodes apart) is left as it is, and the adapter still stops on it.
 */
export const ACCDB_CONNECTED_ANCHOR_LABELLED_DEFAULT = 'LFEA_CONNECTED_ANCHOR_AS_RIGID_JOINT';
/** Two nodes closer than this (metres) are the same point. */
export const ACCDB_CONNECTED_ANCHOR_COINCIDENCE_M = 1e-4;
const NOT_REVIEWED = 'NOT ENGINEER-REVIEWED (anchor to a connected node at the same point, joined as one node)';
const SENTINEL = -1.0101;
const joinedTables = new WeakMap();

/**
 * The tables with coincident rigid CNODE anchors joined, and what was joined.
 * With `diagnostics`, the finding for the joins is pushed there too.
 */
export function joinAccdbConnectedAnchors(tables, diagnostics = null) {
  const result = joinOnce(tables);
  const finding = diagnostics ? accdbConnectedAnchorDiagnostic(result.joins) : null;
  if (finding) diagnostics.push(finding);
  return result;
}

function joinOnce(tables) {
  if (joinedTables.has(tables)) return { tables, joins: joinedTables.get(tables) };
  const rows = (name) => tables[name]?.rows ?? [];
  const candidates = rows('INPUT_RESTRAINTS').filter((row) => (numberOrNull(row.CNODE) ?? 0) > 0);
  if (candidates.length === 0) return { tables, joins: [] };

  const endpoints = new Set(rows('INPUT_BASIC_ELEMENT_DATA').flatMap((row) => [nodeId(row.FROM_NODE), nodeId(row.TO_NODE)]));
  const positions = nodePositions(rows('INPUT_NODAL_COORDINATES'), accdbLengthToMetres(rows('INPUT_UNITS')[0]));
  const alias = new Map();
  const root = (id) => {
    let current = id;
    while (alias.has(current)) current = alias.get(current);
    return current;
  };
  const joins = [];
  const dropped = new Set();
  for (const row of candidates) {
    const node = nodeId(row.NODE_NUM);
    const connected = nodeId(row.CNODE);
    const correspondence = accdbRestraintTypeCorrespondence(numberOrNull(row.RES_TYPEID));
    const separation = distance(positions.get(node), positions.get(connected));
    if (correspondence?.conditioningClass !== 'ANCHOR' || (numberOrNull(row.STIFFNESS) ?? 0) > 0
      || node === connected || !endpoints.has(node) || !endpoints.has(connected)
      || !(separation <= ACCDB_CONNECTED_ANCHOR_COINCIDENCE_M)) continue;
    const [keep, replace] = [root(node), root(connected)];
    if (keep !== replace) alias.set(replace, keep);
    dropped.add(row);
    joins.push(Object.freeze({ nodeId: node, connectedNode: connected, restraintType: correspondence.typeLabel, separationMetres: separation }));
  }
  if (joins.length === 0) return { tables, joins: [] };

  const renamed = (value) => {
    const id = nodeId(value);
    return alias.has(id) ? Number(root(id)) : value;
  };
  const rewrite = (name, fields, keep = () => true) => (tables[name] ? {
    ...tables[name],
    rows: tables[name].rows.filter(keep).map((row) => (fields.some((field) => alias.has(nodeId(row[field])))
      ? { ...row, ...Object.fromEntries(fields.map((field) => [field, renamed(row[field])])) }
      : row)),
  } : tables[name]);
  const result = {
    ...tables,
    INPUT_BASIC_ELEMENT_DATA: rewrite('INPUT_BASIC_ELEMENT_DATA', ['FROM_NODE', 'TO_NODE']),
    INPUT_SIFTEES: rewrite('INPUT_SIFTEES', ['NODE']),
    INPUT_RESTRAINTS: rewrite('INPUT_RESTRAINTS', ['NODE_NUM', 'CNODE'], (row) => !dropped.has(row)),
    // A specified displacement on a joined node moves the joined node.
    ...(tables.INPUT_DISPLMNT ? { INPUT_DISPLMNT: rewrite('INPUT_DISPLMNT', ['NODE_NUM']) } : {}),
    // So does a hanger.
    ...(tables.INPUT_HANGERS ? { INPUT_HANGERS: rewrite('INPUT_HANGERS', ['NODE', 'CNODE']) } : {}),
  };
  const frozen = Object.freeze(joins);
  joinedTables.set(result, frozen);
  return { tables: result, joins: frozen };
}

/** The finding for what was joined, or null. */
export function accdbConnectedAnchorDiagnostic(joins) {
  if (joins.length === 0) return null;
  return {
    severity: 'warn',
    // Accepted before the run: it decides how the two parts are connected.
    disposition: 'CONDITIONAL',
    code: 'ACCDB_CONNECTED_ANCHOR_JOINED',
    message: `${joins.length} anchor(s) tie a node to another node at the same point (CNODE): ${joins.map((row) => `${row.nodeId} to ${row.connectedNode}`).join(', ')}. Each pair is joined as one node (numbered as the anchor's node), which is what a rigid anchor between them does; the anchor force stays inside the joint and is not a support load.`,
    data: { joins, labelledDefault: ACCDB_CONNECTED_ANCHOR_LABELLED_DEFAULT, coincidenceMetres: ACCDB_CONNECTED_ANCHOR_COINCIDENCE_M, review: NOT_REVIEWED },
  };
}

function nodePositions(coordinateRows, metresPerUnit) {
  const positions = new Map();
  const scale = metresPerUnit ?? Number.NaN;
  for (const row of coordinateRows) {
    for (const end of ['FROM', 'TO']) {
      const point = ['X', 'Y', 'Z'].map((axis) => numberOrNull(row[`${end}_NODE_${axis}`]));
      if (point.every((value) => value !== null)) positions.set(nodeId(row[`${end}_NODE`]), point.map((value) => value * scale));
    }
  }
  return positions;
}

function distance(a, b) {
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : Number.NaN;
}

function nodeId(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : String(value ?? '').trim();
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number - SENTINEL) < 0.001) return null;
  return number;
}
