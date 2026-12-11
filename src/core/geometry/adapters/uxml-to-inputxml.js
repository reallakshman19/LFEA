/**
 * UXML -> CAESAR II InputXML text, so a model drafted in the GLB-PCF editor
 * runs through LFEA's own InputXML import: the same unit authority,
 * pre-flight, bend arcs, reducers, tee factors and restraint classifier as a
 * CAESAR export.
 *
 * The InputXML is written in CAESAR's mm / N / kPa / °C unit set (the one
 * BM1 declares), every element with its own values in full (no carried-over
 * blanks), nodes numbered 10, 20, ... along the pipe from an anchor, and
 * restraint types as CAESAR's text labels (ANC, +Y, GUI, LIM, X, Y, Z), which
 * LFEA reads without its numeric export correction.
 *
 * The text is the same for the same UXML (no time stamp), so LFEA's
 * per-model settings, keyed by the content's hash, follow the drawing.
 */
import { readUxmlDocument, UxmlImportError } from './uxml-reader.js';
import { buildUxmlNetwork } from './uxml-network.js';
import { createUxmlPropertyResolver } from './uxml-properties.js';
import { uxmlToCaesarAxes } from './uxml-restraints.js';

export const UXML_INPUTXML_CONVERSION_SCHEMA = 'lfea-uxml-inputxml-conversion/v1';
const UNSET = '-1.010100';
const GRAVITY = 9.80665;
const UNITS_BLOCK = `<UNITS>
<LENGTH LABEL="mm." FACTOR="25.400000"/>
<FORCE LABEL="N." FACTOR="4.448222"/>
<MASS-DYNAMICS LABEL="Kg." FACTOR="0.453592"/>
<MOMENT-INPUT LABEL="N.m." FACTOR="0.112985"/>
<MOMENT-OUTPUT LABEL="N.m." FACTOR="0.112985"/>
<STRESS LABEL="KPa" FACTOR="6.894757"/>
<TEMP LABEL="C" FACTOR="0.555556"/>
<PRESSURE LABEL="KPa" FACTOR="6.894757"/>
<EMOD LABEL="KPa" FACTOR="6.894757"/>
<PDENS LABEL="kg. / cu.cm." FACTOR="0.027680"/>
<IDENS LABEL="kg. / cu.cm." FACTOR="0.027680"/>
<FDENS LABEL="kg. / cu.cm." FACTOR="0.027680"/>
<TRANS_STIFF LABEL="N. / cm." FACTOR="1.751269"/>
<ROTL_STIFF LABEL="N.m. / deg" FACTOR="0.112985"/>
<UNIF_LOAD LABEL="N. / cm." FACTOR="1.751269"/>
<G_LOAD LABEL="g's" FACTOR="1.000000"/>
<WIND_LOAD LABEL="KPa" FACTOR="6.894757"/>
<ELEVATION LABEL="m." FACTOR="0.025400"/>
<COMPOUND_LENGTH LABEL="mm." FACTOR="25.400000"/>
<DIAMETER LABEL="mm." FACTOR="25.400000"/>
<THICKNESS LABEL="mm." FACTOR="25.400000"/>
</UNITS>`;

const f = (value) => Number(value).toFixed(6);
const esc = (value) => String(value ?? '').replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const attrs = (pairs) => pairs.map(([k, v]) => `${k}="${v}"`).join(' ');
const nineOf = (prefix, first) => Array.from({ length: 9 }, (_, i) => [`${prefix}${i + 1}`, i === 0 ? first : UNSET]);

const difference = (b, a) => ({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
const AXIS_COSINES = Object.freeze({ ANC: [0, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], '+Y': [0, 1, 0] });

/**
 * CAESAR writes each restraint with its resolved axis, and LFEA reads the
 * axis from the cosines: a guide is horizontal and square to the pipe, a
 * limit stop along it. A guide on a vertical pipe holds both horizontal
 * axes, written as two-way X and Z.
 */
function withDirection(label, axis, node, notes) {
  if (AXIS_COSINES[label]) return [{ label, cosines: AXIS_COSINES[label] }];
  const m = Math.hypot(axis.x, axis.y, axis.z);
  const d = { x: axis.x / m, y: axis.y / m, z: axis.z / m };
  if (label === 'LIM') return [{ label, cosines: [d.x, d.y, d.z] }];
  const g = Math.hypot(d.z, d.x);
  if (g < 1e-6) {
    notes.push(`Guide at node ${node} is on a vertical pipe: written as two-way X and Z.`);
    return [{ label: 'X', cosines: AXIS_COSINES.X }, { label: 'Z', cosines: AXIS_COSINES.Z }];
  }
  return [{ label, cosines: [d.z / g, 0, -d.x / g] }];
}

function orientNetwork(net) {
  const adjacency = new Map();
  net.elements.forEach((e, i) => { for (const k of [e.a, e.b]) { if (!adjacency.has(k)) adjacency.set(k, []); adjacency.get(k).push(i); } });
  for (const [key, bend] of net.bends) {
    if ((adjacency.get(key) ?? []).length !== 2) throw new UxmlImportError('UXML_BEND_CORNER_JOINS', `Bend ${bend.componentId}: its corner joins ${(adjacency.get(key) ?? []).length} elements, not 2.`);
  }
  const anchors = net.supports.filter((s) => s.restraints.includes('ANC') && !s.location.bend).map((s) => s.location.key);
  const ends = [...adjacency.keys()].filter((k) => adjacency.get(k).length === 1);
  const roots = [...anchors, ...ends, ...adjacency.keys()].filter((k) => !net.bends.has(k));
  const number = new Map();
  const ordered = [];
  const used = new Set();
  let next = 10;
  const root = roots[0] ?? [...adjacency.keys()][0];
  number.set(root, next);
  next += 10;
  const stack = [root];
  while (stack.length) {
    const u = stack[stack.length - 1];
    const i = adjacency.get(u).find((index) => !used.has(index));
    if (i === undefined) { stack.pop(); continue; }
    used.add(i);
    const e = net.elements[i];
    const v = e.a === u ? e.b : e.a;
    if (!number.has(v)) {
      number.set(v, next);
      next += 10;
      ordered.push({ e, from: u, to: v, bend: net.bends.get(v) ?? null });
      stack.push(v);
    } else {
      if (net.bends.has(u) && net.bends.has(v)) throw new UxmlImportError('UXML_LOOP_BETWEEN_BENDS', 'A closed loop ends between two bends; split it with a pipe.');
      ordered.push(net.bends.has(v) ? { e, from: v, to: u, bend: null } : { e, from: u, to: v, bend: null });
    }
  }
  if (used.size !== net.elements.length) {
    throw new UxmlImportError('UXML_MODEL_NOT_CONNECTED', `The drawing is in more than one piece: ${net.elements.length - used.size} of ${net.elements.length} elements are not joined to the rest. Join them in the editor (or export one line).`);
  }
  return { ordered, number };
}

/**
 * Convert UXML text. Returns { content, report }; throws UxmlImportError
 * with the reason when the drawing cannot be analysed as it stands.
 */
export function convertUxmlToInputXml(text, { fileName = 'model.uxml' } = {}) {
  const document = readUxmlDocument(text);
  const net = buildUxmlNetwork(document);
  const properties = createUxmlPropertyResolver(document.units);
  const { ordered, number } = orientNetwork(net);
  const notes = [...net.notes];

  // Supports -> (node number, element to carry it).
  const restraintsByNode = new Map();
  const nearNodeOf = new Map();
  for (const support of net.supports) {
    const { key, bend } = support.location;
    let node = number.get(key);
    let carrier = null;
    let axisRow = null;
    if (bend) {
      const cornerNumber = number.get(bend.bendKey);
      const bendRow = ordered.find((row) => row.bend && row.to === bend.bendKey);
      const from = net.points.get(bendRow.from);
      const corner = net.points.get(bend.bendKey);
      const end = net.points.get(bend.endKey ?? bend.bendKey);
      const near = bend.role === 'END' && ((end.x - corner.x) * (from.x - corner.x) + (end.y - corner.y) * (from.y - corner.y) + (end.z - corner.z) * (from.z - corner.z)) > 0;
      if (bend.role === 'CORNER') notes.push(`Support ${support.componentId} at the corner of bend ${net.bends.get(bend.bendKey).componentId} is placed at the bend's far end.`);
      node = near ? cornerNumber - 1 : cornerNumber;
      if (near) nearNodeOf.set(bend.bendKey, node);
      carrier = near ? bendRow : null;
      axisRow = near ? bendRow : ordered.find((row) => row.from === bend.bendKey) ?? bendRow;
    }
    axisRow ??= ordered.find((row) => row.to === key || row.from === key);
    if (!restraintsByNode.has(node)) restraintsByNode.set(node, { carrier, axisRow, labels: [], name: support.name });
    const entry = restraintsByNode.get(node);
    for (const label of support.restraints) if (!entry.labels.includes(label)) entry.labels.push(label);
    if (entry.labels.includes('ANC')) entry.labels = ['ANC'];
  }

  const rowDelta = (row) => uxmlToCaesarAxes(difference(net.points.get(row.to), net.points.get(row.from)));
  const slots = new Map(ordered.map((row) => [row, []]));
  for (const [node, entry] of restraintsByNode) {
    const candidates = entry.carrier ? [entry.carrier] : ordered.filter((row) => number.get(row.to) === node || number.get(row.from) === node);
    for (const restraint of entry.labels.flatMap((label) => withDirection(label, rowDelta(entry.axisRow), node, notes))) {
      const row = candidates.find((candidate) => slots.get(candidate).length < 6);
      if (!row) throw new UxmlImportError('UXML_TOO_MANY_RESTRAINTS', `Node ${node} has more restraints than its elements can hold.`);
      slots.get(row).push({ node, ...restraint, name: entry.name });
    }
  }
  const sifRows = new Map();
  for (const [key, sif] of net.sifs) {
    const row = ordered.find((r) => r.to === key) ?? ordered.find((r) => r.from === key);
    if (!sifRows.has(row)) sifRows.set(row, []);
    sifRows.get(row).push({ node: number.get(key), type: sif.type });
  }

  const blocks = ordered.map((row) => {
    const { e } = row;
    const p = properties.resolve(e.componentId, e.attributes);
    const reversed = row.from !== e.a;
    const [od, wall, od2, wall2] = e.kind === 'REDUCER' && reversed ? [e.od2, e.wall2, e.od, e.wall] : [e.od, e.wall, e.od2, e.wall2];
    const delta = rowDelta(row);
    const head = attrs([
      ['FROM_NODE', f(number.get(row.from))], ['TO_NODE', f(number.get(row.to))],
      ['DELTA_X', f(delta.x)], ['DELTA_Y', f(delta.y)], ['DELTA_Z', f(delta.z)],
      ['DIAMETER', f(od)], ['WALL_THICK', f(wall)], ['INSUL_THICK', f(p.insulationThicknessMm)], ['CORR_ALLOW', f(p.corrosionMm)],
      ...nineOf('TEMP_EXP_C', f(p.t1C)), ...nineOf('PRESSURE', f(p.p1KPa)), ['HYDRO_PRESSURE', UNSET],
      ['MODULUS', f(p.modulusKPa)], ...nineOf('HOT_MOD', f(p.modulusKPa)), ['POISSONS', f(p.poisson)],
      ['PIPE_DENSITY', f(p.pipeDensityKgCm3)], ['INSUL_DENSITY', f(p.insulationDensityKgCm3)], ['FLUID_DENSITY', f(p.fluidDensityKgCm3)],
      ['REFRACTORY_DENSITY', UNSET], ['REFRACTORY_THK', UNSET], ['CLADDING_DEN', UNSET], ['CLADDING_THK', UNSET], ['INSUL_CLAD_UNIT_WEIGHT', UNSET],
      ['MATERIAL_NUM', f(p.materialNumber)], ['MATERIAL_NAME', esc(p.materialName)],
      ['MILL_TOL_PLUS', UNSET], ['MILL_TOL_MINUS', UNSET], ['SEAM_WELD', UNSET], ['NAME', esc(e.componentId)],
    ]);
    const children = [];
    if (e.kind === 'RIGID') {
      const mass = Number(e.attributes['DRY-MASS-KG']);
      const weight = Number.isFinite(mass) && mass > 0 ? mass * GRAVITY * (e.weightShare ?? 1) : 0;
      if (weight === 0) notes.push(`${e.rigidType} ${e.componentId} has no DRY-MASS-KG: a weightless rigid element.`);
      const type = e.rigidType.includes('VALVE') ? 'Valve' : e.rigidType.includes('FLANGE') ? 'Flange' : 'Unspecified';
      children.push(`<RIGID WEIGHT="${f(weight)}" TYPE="${type}"/>`);
    }
    if (row.bend) {
      const near = nearNodeOf.get(row.to);
      children.push(`<BEND ${attrs([['RADIUS', f(row.bend.radius)], ['TYPE', UNSET], ['ANGLE1', UNSET], ['NODE1', UNSET],
        ['ANGLE2', near ? f(0) : UNSET], ['NODE2', near ? f(near) : UNSET], ['ANGLE3', UNSET], ['NODE3', UNSET],
        ['NUM_MITER', UNSET], ['FITTINGTHICKNESS', UNSET], ['KFACTOR', UNSET]])}/>`);
    }
    if (e.kind === 'REDUCER') children.push(`<REDUCER ${attrs([['DIAMETER2', f(od2)], ['THICKNESS2', f(wall2)], ['ALPHA', UNSET], ['R1', UNSET], ['R2', UNSET]])}/>`);
    (sifRows.get(row) ?? []).forEach((sif, i) => children.push(`<SIF SIF_NUM="${i + 1}" NODE="${f(sif.node)}" TYPE="${f(sif.type)}"/>`));
    slots.get(row).forEach((r, i) => children.push(`<RESTRAINT ${attrs([['NUM', String(i + 1)], ['NODE', f(r.node)], ['TYPE', r.label],
      ['STIFFNESS', UNSET], ['GAP', UNSET], ['FRIC_COEF', UNSET], ['CNODE', UNSET], ['XCOSINE', f(r.cosines[0])], ['YCOSINE', f(r.cosines[1])], ['ZCOSINE', f(r.cosines[2])],
      ['TAG', esc(r.name)], ['GUID', '']])}/>`));
    return `<PIPINGELEMENT ${head}>\n${children.map((c) => `${c}\n`).join('')}</PIPINGELEMENT>`;
  });

  const counts = {
    elements: ordered.length,
    bends: ordered.filter((r) => r.bend).length,
    rigids: ordered.filter((r) => r.e.kind === 'RIGID').length,
    reducers: ordered.filter((r) => r.e.kind === 'REDUCER').length,
    tees: [...net.sifs.values()].filter((s) => s.type === 3).length,
    olets: [...net.sifs.values()].filter((s) => s.type === 5).length,
    restraints: [...slots.values()].reduce((n, list) => n + list.length, 0),
  };
  const model = attrs([['xmlns', ''], ['JOBNAME', esc(fileName)], ['TIME', ''], ['ISSUE_NO', ''], ['NUMELT', counts.elements], ['NUMNOZ', 0], ['NOHGRS', 0],
    ['NUMBEND', counts.bends], ['NUMRIGID', counts.rigids], ['NUMEXPJNT', 0], ['NUMREST', counts.restraints], ['NUMFORCMNT', 0], ['NUMUNFLOAD', 0],
    ['NUMWIND', 0], ['NUMELEOFF', 0], ['NUMALLOW', 0], ['NUMISECT', counts.tees + counts.olets], ['NORTH_Z', '-1'], ['NORTH_Y', '0'], ['NORTH_X', '0']]);
  const content = `<CAESARII xmlns="COADE" VERSION="14.00" XML_TYPE="Input">\n<PIPINGMODEL ${model}>\n${blocks.join('\n')}\n${UNITS_BLOCK}\n</PIPINGMODEL>\n</CAESARII>\n`;
  return Object.freeze({
    content,
    report: Object.freeze({
      schema: UXML_INPUTXML_CONVERSION_SCHEMA,
      sourceFileName: fileName,
      uxmlSchemaVersion: document.schemaVersion,
      components: document.components.length,
      supports: net.supports.length,
      ...counts,
      labelledDefaults: Object.freeze([...net.sizeNotes, ...properties.used]),
      notes: Object.freeze(notes),
      axes: 'editor Z up -> CAESAR Y up (X = x, Y = z, Z = -y)',
    }),
  });
}
