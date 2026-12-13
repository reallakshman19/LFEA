/**
 * A UXML support's restraints, as CAESAR restraint records LFEA reads.
 *
 * The editor draws Z up; CAESAR and LFEA put Y up. So the editor's global Z
 * is CAESAR's Y, its X is CAESAR's X, and its Y is CAESAR's -Z (this keeps
 * the axes right-handed, north along the editor's +Y).
 *
 * The editor's restraint rows ({kind, frame, direction, vector, reference,
 * unilateral, gap, stiffness, load}, attribute ENGINEERING-RESTRAINTS; its
 * restraint form gives gap in mm, stiffness in N/mm and load in N) map as:
 *   ANCHOR / FIXED                      -> ANC
 *   global X / Y / Z, two-way           -> X / Z / Y
 *   global, one-way (REST is global Z)  -> +X, -Z, +Y ... acting along the
 *                                          row's direction, as a rest holds up
 *   global CUSTOM vector                -> that axis, or a skewed record
 *   pipe frame LATERAL, no reference    -> GUI (CAESAR's guide)
 *   pipe frame LATERAL / LATERAL_2 with a reference -> that direction
 *   pipe frame AXIAL                    -> LIM
 *   SPRING / HANGER                     -> a CAESAR hanger: LFEA designs it
 *                                          unless stiffness and load are given
 * gap -> GAP (mm), stiffness -> STIFFNESS, friction (a row's `friction`, or
 * the support's FRICTION-COEFFICIENT) -> FRIC_COEF. LFEA's own pre-flight
 * then names each approximation it makes, as it does for a CAESAR model.
 *
 * Anything else (a flexible anchor, a one-way stop in the pipe frame, a
 * spring that is not vertical) stops the import with the support named.
 * A row with no rows attribute is read from SUPPORT-KIND (REST, GUIDE,
 * LINESTOP, ANCHOR, SPRING, joined with '+'), as the editor itself reads it.
 */
import { UxmlImportError } from './uxml-reader.js';

export const UXML_ONE_WAY_SENSE_LABELLED_DEFAULT = 'LFEA_UXML_ONE_WAY_ALONG_DIRECTION';
const ANCHOR_KINDS = new Set(['ANCHOR', 'ANC', 'FIXED', 'FIX', 'A']);
const HANGER_KINDS = new Set(['SPRING', 'HANGER', 'SPRING-HANGER', 'VARIABLE-SPRING']);
/** The editor's global axis -> CAESAR's axis and the sign of the editor's + along it. */
const GLOBAL_AXIS_TO_CAESAR = Object.freeze({ X: ['X', 1], Y: ['Z', -1], Z: ['Y', 1] });
const FRICTION_FIELDS = ['FRICTION-COEFFICIENT', 'FRICTION', 'MU'];

function rowsFromKind(kindText) {
  return String(kindText || 'REST').toUpperCase().replaceAll(' ', '').split('+').filter(Boolean).map((kind) => ({
    kind,
    frame: ['GUIDE', 'LINESTOP', 'LIMITSTOP'].includes(kind) ? 'PIPE' : 'GLOBAL',
    direction: kind === 'REST' || HANGER_KINDS.has(kind) ? 'Z' : kind === 'GUIDE' ? 'LATERAL' : kind === 'LINESTOP' ? 'AXIAL' : null,
    unilateral: kind === 'REST',
    gap: null,
    stiffness: null,
  }));
}

function declaredRows(component) {
  const text = component.attributes['ENGINEERING-RESTRAINTS'];
  if (text !== undefined && text !== null && text !== '') {
    try {
      const rows = typeof text === 'string' ? JSON.parse(text) : text;
      if (Array.isArray(rows) && rows.length) return rows;
    } catch {
      throw new UxmlImportError('UXML_RESTRAINTS_INVALID', `Support ${component.id}: ENGINEERING-RESTRAINTS is not valid JSON.`, { componentId: component.id });
    }
  }
  const kind = component.attributes['SUPPORT-KIND'] ?? component.attributes.SUPPORT_KIND
    ?? (component.type === 'SUPPORT' ? null : component.type);
  return rowsFromKind(kind);
}

/** Editor (Z up) point or vector -> CAESAR (Y up). */
export function uxmlToCaesarAxes(v) {
  return { x: v.x, y: v.z, z: -v.y };
}

function unitVector(value) {
  if (!value) return null;
  const v = Array.isArray(value) ? { x: value[0], y: value[1], z: value[2] }
    : typeof value === 'string' ? Object.fromEntries(['x', 'y', 'z'].map((k, i) => [k, Number(value.split(',')[i])])) : value;
  const m = Math.hypot(v.x, v.y, v.z);
  return Number.isFinite(m) && m > 0 ? { x: v.x / m, y: v.y / m, z: v.z / m } : null;
}

function optionalNonNegative(row, names, what, refuse) {
  for (const name of names) {
    const value = row[name];
    if (value === undefined || value === null || value === '') continue;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) refuse(`${what} "${value}" is not a number of zero or more`);
    return number;
  }
  return null;
}

function restraintRecord(row, supportFriction, refuse, defaults) {
  const kind = String(row.kind ?? '').trim().toUpperCase();
  const gapMm = optionalNonNegative(row, ['gap'], `${kind} gap`, refuse);
  const stiffness = optionalNonNegative(row, ['stiffness'], `${kind} stiffness`, refuse);
  const load = row.load === undefined || row.load === null || row.load === '' ? null : Number(row.load);
  if (load !== null && !Number.isFinite(load)) refuse(`${kind} load "${row.load}" is not a number`);
  const friction = optionalNonNegative(row, ['friction', 'frictionCoefficient', 'mu'], `${kind} friction`, refuse) ?? supportFriction;
  const common = { kind, gapMm: gapMm || null, stiffnessNPerMm: stiffness, friction: friction || null };

  if (ANCHOR_KINDS.has(kind)) {
    if (common.gapMm || stiffness !== null) refuse('an anchor with a gap or a stiffness (a flexible anchor) is not read from UXML');
    return { ...common, label: 'ANC', frame: 'ANCHOR', gapMm: null, stiffnessNPerMm: null, friction: null };
  }
  const direction = String(row.direction ?? '').trim().toUpperCase();
  if (HANGER_KINDS.has(kind)) {
    if (row.frame === 'PIPE' || !['Z', ''].includes(direction)) refuse(`${kind} acts along ${direction || '(none)'}; a spring hanger must carry the pipe vertically (the editor's Z)`);
    if (stiffness !== null && load === null) refuse(`${kind} gives a stiffness but no load; give both (a predefined spring) or neither (LFEA designs it)`);
    return { ...common, label: 'HANGER', frame: 'HANGER', hanger: { stiffnessNPerMm: load === null ? null : stiffness, loadN: stiffness === null ? null : load } };
  }
  const sense = Number(row.sense ?? row.sign ?? 1) < 0 ? -1 : 1;
  if (row.frame === 'PIPE') {
    if (row.unilateral) refuse(`${kind} is one-way in the pipe frame, which LFEA does not solve`);
    if (!['AXIAL', 'LATERAL', 'LATERAL_2'].includes(direction)) refuse(`${kind} has pipe-frame direction ${direction || '(none)'}`);
    const reference = unitVector(row.reference);
    return { ...common, label: direction === 'AXIAL' ? 'LIM' : 'PIPE', frame: 'PIPE', pipeDirection: direction, reference: reference && uxmlToCaesarAxes(reference) };
  }
  if (row.frame !== 'GLOBAL' && row.frame !== undefined) refuse(`${kind} has frame ${row.frame}`);
  let vector;
  if (direction === 'CUSTOM') {
    const v = unitVector(row.vector);
    if (!v) refuse(`${kind} has a CUSTOM direction with no vector`);
    vector = uxmlToCaesarAxes(v);
  } else {
    const mapped = GLOBAL_AXIS_TO_CAESAR[direction];
    if (!mapped) refuse(`${kind} has global direction ${direction || '(none)'}`);
    const [axis, sign] = mapped;
    vector = { x: 0, y: 0, z: 0, [axis.toLowerCase()]: sign };
  }
  if (row.unilateral && kind !== 'REST' && row.sense === undefined && row.sign === undefined) {
    defaults.add(`one-way ${kind} acts along its direction's + sense, as a rest holds the pipe up (${UXML_ONE_WAY_SENSE_LABELLED_DEFAULT})`);
  }
  return { ...common, label: 'GLOBAL', frame: 'GLOBAL', vector: { x: vector.x * sense, y: vector.y * sense, z: vector.z * sense }, oneWay: Boolean(row.unilateral) };
}

/**
 * CAESAR restraint records for one UXML support component, without repeats;
 * `defaults` collects the labelled-default lines used.
 */
export function uxmlSupportRestraints(component, defaults = new Set()) {
  const refuse = (reason) => {
    throw new UxmlImportError('UXML_SUPPORT_NOT_SUPPORTED', `Support ${component.id}: ${reason}.`, { componentId: component.id });
  };
  let supportFriction = null;
  for (const name of FRICTION_FIELDS) {
    const value = component.attributes[name];
    if (value === undefined || value === null || value === '') continue;
    supportFriction = Number(value);
    if (!Number.isFinite(supportFriction) || supportFriction < 0) refuse(`${name} "${value}" is not a friction coefficient`);
    break;
  }
  const records = declaredRows(component).map((row) => restraintRecord(row, supportFriction, refuse, defaults));
  if (records.some((r) => r.label === 'ANC')) return [records.find((r) => r.label === 'ANC')];
  const seen = new Set();
  return records.filter((r) => { const key = JSON.stringify(r); if (seen.has(key)) return false; seen.add(key); return true; });
}
