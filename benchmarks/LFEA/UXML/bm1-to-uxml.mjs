#!/usr/bin/env node
/**
 * BM1 (benchmarks/LFEA/BM1/BM1_InputXML.xml) rebuilt as a UXML drawing in
 * the GLB-PCF 2.5 editor's layout, as a user would draft it: pipes, elbows
 * (route style: pipes run corner to corner), a concentric reducer, flanges
 * and a valve with their dry mass, rests (two with friction 0.3), guides and
 * two anchors, and the process data as engineering fields on each component.
 *
 * `lfea-uxml-import-check` (UXM-09) converts the drawing and checks that LFEA
 * gives the same stresses as on BM1's own InputXML. Run this script only to
 * re-write bm1-drawing.uxml:  node benchmarks/LFEA/UXML/bm1-to-uxml.mjs
 *
 * Each value comes from BM1's InputXML, carried forward from the element
 * before where CAESAR leaves it blank. CAESAR (Y up) -> editor (Z up):
 * x = X, y = -Z, z = Y.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveRestraintTypeMutation } from '../../../src/core/geometry/adapters/inputxml-restraint-type-mutation.js';

const UNSET = -1.0101;
const isSet = (v) => v !== undefined && Math.abs(Number(v) - UNSET) > 1e-4 && Math.abs(Number(v) - 2 * UNSET) > 1e-4;
const attrsOf = (text) => Object.fromEntries([...text.matchAll(/(\w+)="([^"]*)"/gu)].map((m) => [m[1], m[2]]));
const GRAVITY = 9.80665;

export function bm1ToUxml(inputXml) {
  const carried = {};
  const CARRY = ['DIAMETER', 'WALL_THICK', 'INSUL_THICK', 'CORR_ALLOW', 'TEMP_EXP_C1', 'PRESSURE1', 'PIPE_DENSITY', 'INSUL_DENSITY', 'FLUID_DENSITY'];
  const at = new Map([['10', { x: 0, y: 0, z: 0 }]]);
  const elements = [];
  for (const m of inputXml.matchAll(/<PIPINGELEMENT ([^>]*?)(?:\/>|>([\s\S]*?)<\/PIPINGELEMENT>)/gu)) {
    const a = attrsOf(m[1]);
    for (const key of CARRY) if (isSet(a[key])) carried[key] = Number(a[key]);
    const from = String(Number(a.FROM_NODE));
    const to = String(Number(a.TO_NODE));
    const d = ['DELTA_X', 'DELTA_Y', 'DELTA_Z'].map((k) => (isSet(a[k]) ? Number(a[k]) : 0));
    const p = at.get(from);
    at.set(to, { x: p.x + d[0], y: p.y + d[1], z: p.z + d[2] });
    const children = [...(m[2] ?? '').matchAll(/<(\w+) ([^/]*)\/>/gu)].map((c) => ({ tag: c[1], ...attrsOf(c[2]) }));
    elements.push({ from, to, values: { ...carried }, children });
  }
  const editor = (p) => ({ x: p.x, y: -p.z, z: p.y });
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const unit = (v) => { const m = Math.hypot(v.x, v.y, v.z); return { x: v.x / m, y: v.y / m, z: v.z / m }; };
  const along = (p, v, s) => ({ x: p.x + v.x * s, y: p.y + v.y * s, z: p.z + v.z * s });

  const components = [];
  const fields = (v) => ({
    MATERIAL: 'A106 B',
    'OUTSIDE-DIAMETER': v.DIAMETER, 'WALL-THICKNESS': v.WALL_THICK,
    'TEMPERATURE-1': `${v.TEMP_EXP_C1} C`, 'PRESSURE-1': `${v.PRESSURE1} KPA`, 'CORROSION-ALLOWANCE': `${v.CORR_ALLOW} MM`,
    'MATERIAL-DENSITY-KG-M3': Math.round(v.PIPE_DENSITY * 1e6 * 1e6) / 1e6, 'FLUID-DENSITY-KG-M3': Math.round(v.FLUID_DENSITY * 1e6 * 1e6) / 1e6,
    'INSULATION-THICKNESS': v.INSUL_THICK, 'INSULATION-DENSITY-KG-M3': Math.round(v.INSUL_DENSITY * 1e6 * 1e6) / 1e6,
  });
  const supports = new Map();
  elements.forEach((e, i) => {
    const a = editor(at.get(e.from));
    const b = editor(at.get(e.to));
    const id = `E${e.from}-${e.to}`;
    const rigid = e.children.find((c) => c.tag === 'RIGID');
    const next = elements[i + 1];
    if (rigid) {
      const type = /valve/iu.test(rigid.TYPE) ? 'VALVE' : 'FLANGE';
      components.push({ id, type, attributes: { ...fields(e.values), 'DRY-MASS-KG': Number(rigid.WEIGHT) / GRAVITY }, points: { EP1: a, EP2: b } });
    } else if (next && Math.abs(next.values.DIAMETER - e.values.DIAMETER) > 1e-6) {
      // BM1 20-30: CAESAR's export dropped this reducer record; LFEA infers it from the size change.
      components.push({ id, type: 'REDUCER-CONCENTRIC', attributes: fields(e.values), points: { EP1: a, EP2: b },
        geometry: { odMm: e.values.DIAMETER, wallThicknessMm: e.values.WALL_THICK, reducerSmallOdMm: next.values.DIAMETER, reducerSmallWallThicknessMm: next.values.WALL_THICK } });
    } else {
      components.push({ id, type: 'PIPE', attributes: fields(e.values), points: { EP1: a, EP2: b } });
    }
    const bend = e.children.find((c) => c.tag === 'BEND');
    if (bend) {
      const radius = Number(bend.RADIUS);
      const into = unit(sub(b, a));
      const out = unit(sub(editor(at.get(next.to)), b));
      const angle = Math.acos(Math.max(-1, Math.min(1, into.x * out.x + into.y * out.y + into.z * out.z)));
      const tangent = radius * Math.tan(angle / 2);
      components.push({ id: `BEND-${e.to}`, type: 'ELBOW', attributes: fields(e.values),
        points: { EP1: along(b, into, -tangent), EP2: along(b, out, tangent), CP: b } });
    }
    for (const r of e.children.filter((c) => c.tag === 'RESTRAINT' && isSet(c.NODE))) {
      const node = String(Number(r.NODE));
      const code = resolveRestraintTypeMutation(r.TYPE).typeCode;
      const row = code === '0' ? { kind: 'ANCHOR', frame: 'GLOBAL', direction: null }
        : code === '14' ? { kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true }
          : code === '9' ? { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }
            : null;
      if (!row) throw new Error(`BM1 restraint type ${r.TYPE} at ${node} has no editor row here`);
      if (isSet(r.FRIC_COEF)) row.friction = Number(r.FRIC_COEF);
      if (!supports.has(node)) supports.set(node, []);
      supports.get(node).push(row);
    }
  });
  for (const [node, rows] of supports) {
    components.push({ id: `S${node}`, type: 'SUPPORT', attributes: { 'SUPPORT-NAME': `S${node}`, 'ENGINEERING-RESTRAINTS': JSON.stringify(rows) }, points: { SUPPORT_POINT: editor(at.get(node)) } });
  }
  return writeUxml(components);
}

const xmlEscape = (s) => String(s).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const round = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6 + 0]));
function writeUxml(components) {
  const anchors = [];
  const items = components.map((c) => {
    const anchorIds = Object.entries(c.points).map(([role, point]) => { const id = `${c.id}:${role}`; anchors.push({ id, componentId: c.id, role, point: round(point) }); return id; });
    return { id: c.id, type: c.type, bore: null, rawAttributes: c.attributes, derived: c.geometry ? { engineeringGeometry: c.geometry } : {}, anchorIds };
  });
  const units = { coordinates: 'MM', bore: 'MM', pressure: 'kPa', temperature: 'C' };
  const section = (tag, list) => `  <${tag}>\n${list.map((x) => `    <Item data="${xmlEscape(JSON.stringify(x))}"/>`).join('\n')}\n  </${tag}>`;
  return `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">\n  <Units data="${xmlEscape(JSON.stringify(units))}"/>\n${section('Components', items)}\n${section('Anchors', anchors)}\n</UXML>\n`;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('UXML/bm1-to-uxml.mjs')) {
  const here = new URL('./', import.meta.url);
  const xml = readFileSync(new URL('../BM1/BM1_InputXML.xml', here), 'utf8');
  writeFileSync(new URL('bm1-drawing.uxml', here), bm1ToUxml(xml));
  console.log('wrote benchmarks/LFEA/UXML/bm1-drawing.uxml');
}
