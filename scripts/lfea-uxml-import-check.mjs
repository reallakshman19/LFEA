#!/usr/bin/env node
/**
 * UXML geometry import (src/core/geometry/adapters/uxml-*.js): a model
 * drafted in the GLB-PCF 2.5 editor, exported as UXML, converted to CAESAR
 * InputXML and run through LFEA's own InputXML import.
 *
 * The three fixtures in benchmarks/LFEA/UXML were written by the editor's own
 * export code (benchmarks/LFEA/UXML/README.md).
 *
 * UXM-01  Editor route (Z up, two automatic elbows, anchor, rest+guide, rest):
 *         5 elements, 2 bends, the riser along CAESAR's Y; every pipe end and
 *         support point of the drawing is a node of LFEA's geometry, at the
 *         drawing's point turned Y up.
 * UXM-02  Both elbow styles: the route tool's (pipes run to the corner) and
 *         PCF's (pipes stop at the elbow ends) give the same InputXML.
 * UXM-03  Each fixture runs: pre-flight not BLOCK, the solve CURRENT, the B31.3
 *         check published with its bends, welding tee and reducer.
 * UXM-04  A straight pipe fixed at both ends under its own weight: the
 *         sustained stress at each anchor is wL^2/12 / Z, within 0.5%.
 * UXM-05  What cannot be analysed stops with the reason: a stainless line,
 *         a spring, a support off the pipe, a drawing in two pieces, a
 *         non-topology UXML, a pipe with no size.
 * UXM-06  The InputXML is the same text for the same UXML, and every assumed
 *         value is listed as a labelled default.
 * UXM-07  The Source tab: a .uxml file loads through the same controller as
 *         an InputXML, reports its conversion, and a drawing that cannot be
 *         read leaves the previous source in place.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convertUxmlToInputXml } from '../src/core/geometry/adapters/uxml-to-inputxml.js';
import { inputXmlToCanonicalGeometry } from '../src/core/geometry/adapters/inputXmlToCanonicalGeometry.js';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight, prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { LinearPipingInputXmlSourceWorkflowController } from '../src/workspace/linear-piping-inputxml-source-workflow.js';

const DIR = new URL('../benchmarks/LFEA/UXML/', import.meta.url);
const fixture = (name) => readFileSync(new URL(name, DIR), 'utf8');

function runModel(fileName, content) {
  const probe = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ['IXP-W'] }));
  const ids = probe.preparation.physicalPreparation.physicalCases.map((row) => row.caseId).filter((id) => id !== 'IXP-HYD');
  let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ids }));
  assert.notEqual(preFlight.status, 'BLOCK', `${fileName} pre-flight`);
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (UXML check)', reason: 'UXML import check' });
  }
  const state = createLfeaNativeExecutionAuthority({ supportFriction: true }).run(preFlight, { requestedCaseIds: ids });
  assert.equal(state.currentness, 'CURRENT', `${fileName} solve: ${state.error ?? state.reason ?? ''}`);
  const resultsState = createLfeaNativeResultsAuthority().recover(preFlight, state);
  const b31 = createLfeaNativeB31PublicationAuthority();
  const status = runLfeaPracticalB31Check({
    sourceController: { getPreFlight: () => preFlight },
    executionAuthority: { getState: () => state, run: () => state },
    stageNativeB31Authority: (input) => b31.stage(preFlight, input),
    authorizeNativeB31Authority: (approval) => b31.authorize(preFlight, approval),
    publishNativeB31Application: () => b31.publish(preFlight, state, resultsState),
  }, { scMpa: 137.9, shMpa: 120 });
  return { status, rows: b31.getState().application.results, ids };
}

// A UXML document in the editor's own layout, for hand-made drawings.
const xmlEscape = (s) => String(s).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
function makeUxml(components, { schemaVersion = 'uxml-topology-v1', units = { coordinates: 'MM', bore: 'MM', pressure: 'kPa', temperature: 'C' } } = {}) {
  const anchors = [];
  const items = components.map((c) => {
    const anchorIds = Object.entries(c.points).map(([role, point]) => { const id = `${c.id}:${role}`; anchors.push({ id, componentId: c.id, role, point }); return id; });
    return { id: c.id, type: c.type, bore: c.bore ?? null, rawAttributes: c.attributes ?? {}, derived: {}, anchorIds };
  });
  const section = (tag, list) => `  <${tag}>\n${list.map((x) => `    <Item data="${xmlEscape(JSON.stringify(x))}"/>`).join('\n')}\n  </${tag}>`;
  return `<UXML schemaVersion="${schemaVersion}" profile="UXML-TOPOLOGY-FULL">\n  <Units data="${xmlEscape(JSON.stringify(units))}"/>\n${section('Components', items)}\n${section('Anchors', anchors)}\n</UXML>\n`;
}
const P = (x, y, z) => ({ x, y, z });
const pipe = (id, a, b, attributes = {}) => ({ id, type: 'PIPE', bore: 150, attributes: { SCHEDULE: '40', ...attributes }, points: { EP1: a, EP2: b } });
const support = (id, point, kind, attributes = {}) => ({ id, type: 'SUPPORT', attributes: { 'SUPPORT-KIND': kind, ...attributes }, points: { SUPPORT_POINT: point } });

// UXM-01
const route = convertUxmlToInputXml(fixture('editor-route-L.uxml'), { fileName: 'editor-route-L.uxml' });
assert.deepEqual([route.report.elements, route.report.bends, route.report.supports, route.report.restraints], [5, 2, 4, 5]);
const types = [...route.content.matchAll(/<RESTRAINT [^>]*TYPE="([^"]+)"/gu)].map((m) => m[1]).sort();
assert.deepEqual(types, ['+Y', '+Y', 'ANC', 'ANC', 'GUI']);
assert.match(route.content, /DELTA_X="0\.000000" DELTA_Y="3000\.000000" DELTA_Z="0\.000000"/u, 'the riser along the editor Z is CAESAR Y');
const geometry = inputXmlToCanonicalGeometry(route.content);
const nodes = geometry.nodes.map((n) => [n.x, n.y, n.z]);
const drawn = [[0, 0, 0], [3000, 0, 0], [6000, 0, 0], [6000, 2000, 0], [6000, 4000, 0], [6000, 4000, 3000]];
for (const [x, y, z] of drawn) {
  const want = [x, z, -y];
  assert.ok(nodes.some((n) => n.every((v, i) => Math.abs(v - want[i]) < 1e-6)), `drawn point (${x}, ${y}, ${z}) is a node at (${want})`);
}
assert.ok(route.content.includes('RADIUS="250.000000"'), 'the route tool\'s 250 mm elbow trim at 90 degrees is a 250 mm radius');
console.log('LFEA-UXM-01 PASS editor route: 5 elements, 2 bends of radius 250, anchors, rests as +Y and a guide; every drawn point is a node, Y up');

// UXM-02
const strip = (text) => text.replace(/ (NAME|JOBNAME|TAG)="[^"]*"/gu, '');
const pcf = convertUxmlToInputXml(fixture('editor-components-L.uxml'), { fileName: 'editor-components-L.uxml' });
assert.equal(strip(pcf.content), strip(route.content));
console.log('LFEA-UXM-02 PASS route-tool and PCF-style elbows give the same InputXML');

// UXM-03
const l = runModel('editor-route-L.uxml', route.content);
assert.match(l.status, /B31J bend SIFs at 24 bend end\(s\)/u);
assert.ok(l.ids.includes('IXP-WPT'), 'T1 and P1 from LFEA-T1-C and LFEA-P1-KPA give the operating case');
const tee = convertUxmlToInputXml(fixture('editor-components-tee-reducer.uxml'), { fileName: 'tee.uxml' });
assert.deepEqual([tee.report.tees, tee.report.reducers, tee.report.rigids, tee.report.bends], [1, 1, 1, 1]);
const t = runModel('tee.uxml', tee.content);
assert.match(t.status, /B31J SIFs at 2 reducer end\(s\) and 3 welding-tee end\(s\)/u);
console.log(`LFEA-UXM-03 PASS both fixtures run: L ${l.rows.length} checks (cases ${l.ids.join(' ')}), tee/reducer/flange ${t.rows.length} checks`);

// UXM-04
const L = 6000;
const N = 6; // six 1 m pipes: an element with both ends anchored has nothing to solve
const beamPipes = Array.from({ length: N }, (_, i) => pipe(`B${i + 1}`, P(i * L / N, 0, 0), P((i + 1) * L / N, 0, 0)));
const beam = convertUxmlToInputXml(makeUxml([...beamPipes, support('A', P(0, 0, 0), 'ANCHOR'), support('B', P(L, 0, 0), 'ANCHOR')]));
const sustained = runModel('beam.uxml', beam.content).rows.filter((row) => row.checkId.startsWith('B31-SUS-'));
const od = 168.3;
const id = od - 2 * 7.11;
const w = 7833e-9 * 9.80665 * Math.PI / 4 * (od ** 2 - id ** 2);
const z = Math.PI / 32 * (od ** 4 - id ** 4) / od;
const expected = (w * L ** 2 / 12) / z;
const atAnchors = sustained.filter((row) => /\.E1-I-|\.E6-J-/u.test(row.checkId));
assert.equal(atAnchors.length, 2, sustained.map((row) => row.checkId).join(' '));
for (const row of atAnchors) {
  const error = Math.abs(row.codeResult.calculatedStress / 1e6 / expected - 1); // published in Pa
  assert.ok(error < 0.005, `${row.checkId}: ${row.codeResult.calculatedStress / 1e6} MPa vs wL²/12Z ${expected.toFixed(4)} MPa`);
}
console.log(`LFEA-UXM-04 PASS fixed-fixed pipe under weight: anchor stress ${(atAnchors[0].codeResult.calculatedStress / 1e6).toFixed(4)} MPa = wL²/12Z ${expected.toFixed(4)} MPa within 0.5%`);

// UXM-05
const refuses = (components, code, options) => assert.throws(() => convertUxmlToInputXml(makeUxml(components, options)), (error) => error.code === code, code);
const two = [support('A', P(0, 0, 0), 'ANCHOR'), support('B', P(L, 0, 0), 'ANCHOR')];
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0), { MATERIAL: 'A312 TP316L' }), ...two], 'UXML_MATERIAL_NOT_SUPPORTED');
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0)), ...two, support('S', P(3000, 0, 0), 'SPRING')], 'UXML_SUPPORT_NOT_SUPPORTED');
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0)), ...two, support('S', P(3000, 500, 0), 'REST')], 'UXML_POINT_NOT_ON_PIPE');
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0)), pipe('B2', P(0, 2000, 0), P(L, 2000, 0)), ...two], 'UXML_MODEL_NOT_CONNECTED');
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0)), ...two], 'UXML_SCHEMA_UNSUPPORTED', { schemaVersion: 'uxml-scene-v1' });
refuses([{ ...pipe('B1', P(0, 0, 0), P(L, 0, 0)), bore: null }, ...two], 'UXML_SIZE_UNRESOLVED');
refuses([pipe('B1', P(0, 0, 0), P(L, 0, 0), { 'PRESSURE-1': '10 ATM' }), ...two], 'UXML_FIELD_UNREADABLE');
console.log('LFEA-UXM-05 PASS stainless, spring, off-pipe support, two pieces, non-topology UXML, an unsized pipe and an unreadable pressure stop with the reason');

// UXM-06
assert.equal(convertUxmlToInputXml(fixture('editor-route-L.uxml'), { fileName: 'editor-route-L.uxml' }).content, route.content);
for (const label of ['LFEA_UXML_PIPE_SIZE_B36_10M', 'LFEA_UXML_CARBON_STEEL_A106B', 'LFEA_UXML_PROCESS_DEFAULTS']) {
  assert.ok(route.report.labelledDefaults.some((line) => line.includes(label)) || beam.report.labelledDefaults.some((line) => line.includes(label)), label);
}
assert.ok(beam.report.labelledDefaults.some((line) => /no temperature: T1 = 21/u.test(line)));
// A value with its unit word, under the keys the editor's info panel shows (PCF-sourced models).
const worded = convertUxmlToInputXml(makeUxml([pipe('B1', P(0, 0, 0), P(L / 2, 0, 0), { 'PRESSURE-1': '10 BARG', 'TEMPERATURE-1': '248 F' }),
  pipe('B2', P(L / 2, 0, 0), P(L, 0, 0), { 'PRESSURE-1': '10 BARG', 'TEMPERATURE-1': '248 F' }), ...two]));
assert.match(worded.content, /TEMP_EXP_C1="120\.000000"/u);
assert.match(worded.content, /PRESSURE1="1000\.000000"/u);
assert.ok(!worded.report.labelledDefaults.some((line) => /no (temperature|pressure)/u.test(line)));
console.log('LFEA-UXM-06 PASS the same UXML gives the same InputXML; values not in the drawing are labelled defaults; "10 BARG" and "248 F" under PRESSURE-1 / TEMPERATURE-1 read as 1000 kPa and 120 °C');

// UXM-07
const controller = new LinearPipingInputXmlSourceWorkflowController({ append() {} }, { createElement() {} }, {});
const asFile = (name, text) => ({ name, text: async () => text });
const loaded = await controller.loadUxmlFile(asFile('editor-route-L.uxml', fixture('editor-route-L.uxml')));
assert.equal(loaded.fileName, 'editor-route-L.uxml');
assert.notEqual(loaded.preFlightStatus, 'BLOCK');
assert.equal(loaded.elementCount, 5);
assert.equal(loaded.uxmlConversion.bends, 2);
assert.match(loaded.message, /^UXML editor-route-L\.uxml converted to CAESAR InputXML: 5 element\(s\), 2 bend\(s\), 4 support\(s\)/u);
const kept = loaded.contentSha256;
const refused = await controller.loadUxmlFile(asFile('bad.uxml', makeUxml([pipe('B1', P(0, 0, 0), P(L, 0, 0), { MATERIAL: 'SS316' }), ...two])));
assert.equal(refused, null);
const after = controller.getSnapshot();
assert.equal(after.contentSha256, kept, 'the previous source stays');
assert.match(after.error, /not carbon steel/u);
console.log('LFEA-UXM-07 PASS the Source tab loads a .uxml as InputXML with its conversion report; an unreadable drawing keeps the previous source');
console.log('LFEA UXML import check PASS');
