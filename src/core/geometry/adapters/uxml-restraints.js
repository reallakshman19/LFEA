/**
 * A UXML support's restraints, as CAESAR restraint types LFEA solves.
 *
 * The editor draws Z up; CAESAR and LFEA put Y up. So the editor's global Z
 * is CAESAR's Y, its X is CAESAR's X, and its Y is CAESAR's -Z (this keeps
 * the axes right-handed, north along the editor's +Y).
 *
 * The editor's restraint rows ({kind, frame, direction, unilateral, gap,
 * stiffness}, attribute ENGINEERING-RESTRAINTS) map as:
 *   ANCHOR / FIXED                     -> ANC
 *   REST (global Z, one-way)           -> +Y   (holds the pipe up, lets it lift)
 *   global X / Y / Z, two-way          -> X / Z / Y
 *   GUIDE (pipe frame, lateral)        -> GUI  (CAESAR's guide)
 *   LINESTOP (pipe frame, axial)       -> LIM
 * A row with no rows attribute is read from SUPPORT-KIND (REST, GUIDE,
 * LINESTOP, ANCHOR, joined with '+'), as the editor itself reads it.
 *
 * Anything else (a spring, a gap, a stiffness, a one-way stop other than a
 * rest, a custom direction) stops the import with the support named: a
 * support modelled as some other kind changes every load downstream of it.
 */
import { UxmlImportError } from './uxml-reader.js';

const ANCHOR_KINDS = new Set(['ANCHOR', 'ANC', 'FIXED', 'FIX', 'A']);
const GLOBAL_AXIS_TO_CAESAR = Object.freeze({ X: 'X', Y: 'Z', Z: 'Y' });

function rowsFromKind(kindText) {
  return String(kindText || 'REST').toUpperCase().replaceAll(' ', '').split('+').filter(Boolean).map((kind) => ({
    kind,
    frame: ['GUIDE', 'LINESTOP', 'LIMITSTOP'].includes(kind) ? 'PIPE' : 'GLOBAL',
    direction: kind === 'REST' || kind === 'SPRING' ? 'Z' : kind === 'GUIDE' ? 'LATERAL' : kind === 'LINESTOP' ? 'AXIAL' : null,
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

function caesarLabel(row, refuse) {
  const kind = String(row.kind ?? '').trim().toUpperCase();
  if (row.gap !== null && row.gap !== undefined && Number(row.gap) !== 0) refuse(`${kind} has a gap of ${row.gap}`);
  if (row.stiffness !== null && row.stiffness !== undefined) refuse(`${kind} has a stiffness of ${row.stiffness}`);
  if (ANCHOR_KINDS.has(kind)) return 'ANC';
  if (kind === 'SPRING' || kind === 'HANGER') refuse('a spring hanger is not read from UXML');
  if (row.frame === 'PIPE') {
    if (row.unilateral) refuse(`${kind} is one-way in the pipe frame`);
    if (row.direction === 'LATERAL') return 'GUI';
    if (row.direction === 'AXIAL') return 'LIM';
    return refuse(`${kind} has pipe-frame direction ${row.direction ?? '(none)'}`);
  }
  if (row.frame === 'GLOBAL' || row.frame === undefined) {
    const axis = GLOBAL_AXIS_TO_CAESAR[String(row.direction ?? '').toUpperCase()];
    if (!axis) return refuse(`${kind} has global direction ${row.direction ?? '(none)'}`);
    if (!row.unilateral) return axis;
    if (axis === 'Y') return '+Y';
    return refuse(`${kind} is one-way along the editor's ${row.direction}, and the UXML does not say which way`);
  }
  return refuse(`${kind} has frame ${row.frame}`);
}

/** CAESAR restraint labels for one UXML support component, without repeats. */
export function uxmlSupportRestraints(component) {
  const refuse = (reason) => {
    throw new UxmlImportError('UXML_SUPPORT_NOT_SUPPORTED', `Support ${component.id}: ${reason}. LFEA's UXML import reads anchors, rests, two-way supports, guides and line stops.`, { componentId: component.id });
  };
  const labels = [...new Set(declaredRows(component).map((row) => caesarLabel(row, refuse)))];
  return labels.includes('ANC') ? ['ANC'] : labels;
}

/** Editor (Z up) point or vector -> CAESAR (Y up). */
export function uxmlToCaesarAxes(v) {
  return { x: v.x, y: v.z, z: -v.y };
}
