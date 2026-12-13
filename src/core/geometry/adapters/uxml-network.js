/**
 * Turns UXML components into an analysis network: straight elements between
 * points, bends at corner points, tee and olet points, and supports placed on
 * the pipe.
 *
 * The editor writes an elbow two ways. Its route tool runs each pipe from
 * corner to corner and lays the elbow over both ends (EP1 and EP2 sit inside
 * the pipes, CP at the corner). PCF-style models stop each pipe at the
 * elbow's EP1 and start the next at EP2. CAESAR, and so LFEA, wants the
 * first: an element ends at the corner and carries the bend radius. So a
 * pipe that stops at EP1 is run on to the corner, and the next pipe starts
 * at the corner. The radius is the elbow's own: tangent length / tan(angle/2).
 *
 * Points are joined when they agree to 0.1 mm.
 */
import { resolveUxmlPipeSize } from './uxml-pipe-sizes.js';
import { uxmlSupportRestraints } from './uxml-restraints.js';
import { UxmlImportError } from './uxml-reader.js';

const PIPE_TYPES = new Set(['PIPE', 'TUBE']);
const ELBOW_TYPES = new Set(['ELBOW', 'BEND']);
const TEE_TYPES = new Set(['TEE']);
const OLET_TYPES = new Set(['OLET', 'WELDOLET', 'SOCKOLET', 'THREDOLET', 'SWEEPOLET', 'LATROLET', 'NIPOLET', 'ELBOLET']);
const SUPPORT_TYPES = new Set(['SUPPORT', 'ANCHOR', 'GUIDE', 'REST', 'HANGER', 'LINESTOP', 'RESTRAINT']);
const ON_LINE_MM = 1.0;

export const UXML_SIF_WELDING_TEE = 3;
export const UXML_SIF_WELDOLET = 5;

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a) => Math.hypot(a.x, a.y, a.z);
const unit = (a) => { const m = length(a); return m > 0 ? { x: a.x / m, y: a.y / m, z: a.z / m } : null; };
const parallel = (a, b) => { const ua = unit(a); const ub = unit(b); return ua !== null && ub !== null && dot(ua, ub) > 0.9999; };
export const uxmlPointKey = (p) => [p.x, p.y, p.z].map((v) => Math.round(v * 10)).join(',');

const fail = (code, message, data) => { throw new UxmlImportError(code, message, data); };

function sizeOf(component, end, notes) {
  const g = component.geometry;
  const a = component.attributes;
  const spec = {
    run: { explicitOd: g.odMm ?? a['OUTSIDE-DIAMETER'], explicitWall: g.wallThicknessMm ?? a['WALL-THICKNESS'], bore: component.bore ?? a.SIZE },
    branch: { explicitOd: g.branchOdMm, explicitWall: g.branchWallThicknessMm, bore: component.branchBore ?? component.bore ?? a.SIZE },
    small: { explicitOd: g.reducerSmallOdMm, explicitWall: g.reducerSmallWallThicknessMm, bore: component.outletBore },
  }[end];
  try {
    const size = resolveUxmlPipeSize({ ...spec, schedule: a.SCHEDULE, what: `${component.type} ${component.id}` });
    for (const line of size.basis) notes.add(line);
    return size;
  } catch (error) {
    return fail('UXML_SIZE_UNRESOLVED', error.message, { componentId: component.id });
  }
}

export function buildUxmlNetwork(document) {
  const points = new Map();
  const elements = [];
  const bends = new Map();
  const sifs = new Map();
  const supports = [];
  const sizeNotes = new Set();
  const notes = [];
  const at = (point) => { const key = uxmlPointKey(point); if (!points.has(key)) points.set(key, point); return key; };
  const add = (component, kind, from, to, size, extra = {}) => {
    if (uxmlPointKey(from) === uxmlPointKey(to)) return null;
    const element = { componentId: component.id, kind, a: at(from), b: at(to), od: size.od, wall: size.wall, attributes: component.attributes, ...extra };
    elements.push(element);
    return element;
  };
  const need = (component, ...roles) => {
    const missing = roles.filter((role) => !component.points[role]);
    if (missing.length) fail('UXML_COMPONENT_POINTS_MISSING', `${component.type} ${component.id} has no ${missing.join(', ')} point.`, { componentId: component.id });
  };

  const elbows = [];
  const olets = [];
  for (const component of document.components) {
    const { type, points: p } = component;
    if (PIPE_TYPES.has(type)) { need(component, 'EP1', 'EP2'); add(component, 'PIPE', p.EP1, p.EP2, sizeOf(component, 'run', sizeNotes)); }
    else if (ELBOW_TYPES.has(type)) { need(component, 'EP1', 'EP2', 'CP'); elbows.push(component); }
    else if (type.startsWith('REDUCER')) {
      need(component, 'EP1', 'EP2');
      const large = sizeOf(component, 'run', sizeNotes);
      const small = sizeOf(component, 'small', sizeNotes);
      add(component, 'REDUCER', p.EP1, p.EP2, large, { od2: small.od, wall2: small.wall });
    } else if (TEE_TYPES.has(type)) {
      need(component, 'EP1', 'EP2', 'CP', 'BP');
      const run = sizeOf(component, 'run', sizeNotes);
      add(component, 'PIPE', p.EP1, p.CP, run);
      add(component, 'PIPE', p.CP, p.EP2, run);
      add(component, 'PIPE', p.CP, p.BP, sizeOf(component, 'branch', sizeNotes));
      sifs.set(at(p.CP), { type: UXML_SIF_WELDING_TEE, componentId: component.id });
    } else if (OLET_TYPES.has(type)) { need(component, 'CP', 'BP'); olets.push(component); }
    else if (SUPPORT_TYPES.has(type) || (p.SUPPORT_POINT && !p.EP1)) {
      const point = p.SUPPORT_POINT ?? p.POS ?? p.CP ?? p.EP1;
      if (!point) fail('UXML_COMPONENT_POINTS_MISSING', `Support ${component.id} has no point.`, { componentId: component.id });
      supports.push({ componentId: component.id, name: component.attributes['SUPPORT-NAME'] ?? component.name ?? component.id, point, restraints: uxmlSupportRestraints(component, sizeNotes) });
    } else if (p.EP1 && p.EP2) {
      add(component, 'RIGID', p.EP1, p.EP2, sizeOf(component, 'run', sizeNotes), { rigidType: type });
    } else {
      notes.push(`${type || 'Untyped'} ${component.id} has no pipe end points and is not part of the analysis.`);
    }
  }

  const endingAt = (key, except) => elements.filter((e) => e !== except && (e.a === key || e.b === key));
  const otherEnd = (e, key) => points.get(e.a === key ? e.b : e.a);
  const moveEnd = (e, fromKey, toPoint) => { const k = at(toPoint); if (e.a === fromKey) e.a = k; else e.b = k; };

  for (const elbow of elbows) {
    const { EP1, EP2, CP } = elbow.points;
    const t1 = length(sub(CP, EP1));
    const t2 = length(sub(CP, EP2));
    const u1 = unit(sub(CP, EP1));
    const u2 = unit(sub(EP2, CP));
    if (!u1 || !u2) fail('UXML_ELBOW_DEGENERATE', `Elbow ${elbow.id} has a zero-length tangent.`, { componentId: elbow.id });
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
    if (angle < Math.PI / 180 || angle > Math.PI * 179 / 180) fail('UXML_ELBOW_ANGLE', `Elbow ${elbow.id} turns ${(angle * 180 / Math.PI).toFixed(2)} degrees.`, { componentId: elbow.id });
    if (Math.abs(t1 - t2) > ON_LINE_MM) notes.push(`Elbow ${elbow.id}: tangent lengths ${t1.toFixed(1)} and ${t2.toFixed(1)} mm differ; the radius uses EP1's.`);
    const cKey = at(CP);
    if (bends.has(cKey)) fail('UXML_ELBOW_SHARED_CORNER', `Elbows ${bends.get(cKey).componentId} and ${elbow.id} share a corner point.`, { componentId: elbow.id });
    const size = sizeOf(elbow, 'run', sizeNotes);
    for (const [end, toward] of [[EP1, sub(CP, EP1)], [EP2, sub(CP, EP2)]]) {
      // Route style: a pipe already reaches the corner along this tangent.
      const reaching = endingAt(cKey).find((e) => parallel(sub(CP, otherEnd(e, cKey)), toward));
      if (reaching) continue;
      // PCF style: a pipe stops at the elbow end; run it on to the corner.
      // A flange, valve or reducer there keeps its length: the elbow's own
      // tangent becomes an element of its own.
      const endKey = uxmlPointKey(end);
      const stopping = endingAt(endKey).filter((e) => parallel(sub(end, otherEnd(e, endKey)), toward));
      if (stopping.length === 1 && stopping[0].kind === 'PIPE' && endingAt(endKey, stopping[0]).length === 0) moveEnd(stopping[0], endKey, CP);
      else add(elbow, 'PIPE', end, CP, size); // nothing (or a fitting) at that end: the elbow's own tangent
    }
    bends.set(cKey, { componentId: elbow.id, radius: t1 / Math.tan(angle / 2), angleDeg: angle * 180 / Math.PI, ends: [uxmlPointKey(EP1), uxmlPointKey(EP2)] });
  }

  const bendZone = (key, point) => {
    for (const [cKey, bend] of bends) {
      if (bend.ends.includes(key)) return { bendKey: cKey, role: 'END', endKey: key };
      if (cKey === key) return { bendKey: cKey, role: 'CORNER' };
      const corner = points.get(cKey);
      const reach = bend.radius * Math.tan((bend.angleDeg * Math.PI / 180) / 2);
      if (length(sub(point, corner)) < reach - ON_LINE_MM && elements.some((e) => (e.a === cKey || e.b === cKey) && onSegment(e, point))) {
        return { bendKey: cKey, role: 'INSIDE' };
      }
    }
    return null;
  };
  const onSegment = (e, point) => {
    const a = points.get(e.a);
    const ab = sub(points.get(e.b), a);
    const t = dot(sub(point, a), ab) / dot(ab, ab);
    if (!(t > 0 && t < 1)) return false;
    return length(sub(point, { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t })) <= ON_LINE_MM;
  };
  const placeOnPipe = (what, componentId, point) => {
    const key = uxmlPointKey(point);
    const zone = bendZone(key, point);
    if (zone?.role === 'INSIDE') fail('UXML_POINT_INSIDE_BEND', `${what} ${componentId} lies on the curve of bend ${bends.get(zone.bendKey).componentId}; move it to the bend's end or off the bend.`, { componentId });
    if (zone) return { key: zone.role === 'END' ? zone.endKey : key, bend: zone };
    if (points.has(key) && elements.some((e) => e.a === key || e.b === key)) return { key, bend: null };
    const host = elements.find((e) => onSegment(e, point));
    if (!host) fail('UXML_POINT_NOT_ON_PIPE', `${what} ${componentId} at (${point.x}, ${point.y}, ${point.z}) mm is not on any pipe.`, { componentId });
    if (host.kind === 'REDUCER') fail('UXML_POINT_ON_REDUCER', `${what} ${componentId} lies inside reducer ${host.componentId}.`, { componentId });
    const newKey = at(point);
    const tail = { ...host, a: newKey };
    if (host.kind === 'RIGID' && host.weightShare === undefined) host.weightShare = 1;
    if (host.kind === 'RIGID') {
      const total = length(sub(points.get(host.b), points.get(host.a)));
      const part = length(sub(point, points.get(host.a))) / total;
      tail.weightShare = host.weightShare * (1 - part);
      host.weightShare *= part;
    }
    host.b = newKey;
    elements.push(tail);
    return { key: newKey, bend: null };
  };

  for (const olet of olets) {
    const header = placeOnPipe('Olet', olet.id, olet.points.CP);
    if (header.bend) fail('UXML_OLET_ON_BEND', `Olet ${olet.id} sits on bend ${bends.get(header.bend.bendKey).componentId}.`, { componentId: olet.id });
    add(olet, 'PIPE', points.get(header.key), olet.points.BP, sizeOf(olet, 'branch', sizeNotes));
    sifs.set(header.key, { type: UXML_SIF_WELDOLET, componentId: olet.id });
  }
  const placed = supports.map((support) => ({ ...support, location: placeOnPipe('Support', support.componentId, support.point) }));
  if (elements.length === 0) fail('UXML_NO_PIPE', 'This UXML has no pipe, fitting or other component with two end points.');
  return { points, elements, bends, sifs, supports: placed, sizeNotes: [...sizeNotes], notes };
}
