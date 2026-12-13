#!/usr/bin/env node
/**
 * UXML import, phase 2 (task 1 of docs/HANDOVER-REPORT-2026-12-11.md): every
 * load case and the full support set from a drawing.
 *
 * UXM-08  TEMPERATURE-2, TEMPERATURE-3 and HYDRO-PRESSURE give LFEA's T2, T3
 *         and hydrotest cases. A pipe anchored at both ends: each case's end
 *         force is E·A·α·ΔT at LFEA's own thermal strain, and the hydrotest
 *         carries the pipe full of water. Elements without T2 in a drawing
 *         where others have one get the installation temperature (InputXML
 *         carries a blank forward); a P2 unlike P1 stops at import.
 * UXM-09  BM1 drawn in the editor (bm1-drawing.uxml, from bm1-to-uxml.mjs)
 *         gives the same stress at every one of LFEA's B31.3 checks as BM1's
 *         own InputXML, in every case LFEA runs, friction included.
 * UXM-10  Supports: friction, a gap, a stiffness, signed one-way supports, a
 *         skewed spring support and a pipe-frame second lateral are written
 *         as CAESAR writes them, and LFEA's pre-flight names its
 *         approximations as it does for a CAESAR model.
 * UXM-11  A drawn spring hanger with no rate is designed by LFEA, on the Source
 *         tab's own path, to the weight a rigid vertical support carries in
 *         its place; one with a rate and load is written as a predefined spring.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convertUxmlToInputXml } from '../src/core/geometry/adapters/uxml-to-inputxml.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight, prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { LinearPipingInputXmlSourceWorkflowController } from '../src/workspace/linear-piping-inputxml-source-workflow.js';
import { bm1ToUxml } from '../benchmarks/LFEA/UXML/bm1-to-uxml.mjs';
import { fixture, makeUxml, P, pipe, runModel, support } from './lfea-uxml-fixtures.mjs';

const G = 9.80665;
const OD = 0.1683;
const ID = OD - 2 * 0.00711;
const AREA = Math.PI / 4 * (OD ** 2 - ID ** 2);
const E = 203395328e3; // A106 B, Pa
const close = (a, b, tolerance, what) => assert.ok(Math.abs(a / b - 1) < tolerance, `${what}: ${a} vs ${b}`);

/** Pre-flight with every case LFEA builds, and each case's execution (friction off). */
function solveAll(content, fileName = 'drawing.xml') {
  const intake = (ids) => createLinearPipingInputXmlIntake({ fileName, content }, { requestedCaseIds: ids });
  const probe = prepareLinearPipingInputXmlPreFlight(intake(['IXP-W']));
  const ids = probe.preparation.physicalPreparation.physicalCases.map((row) => row.caseId);
  let preFlight = prepareLinearPipingInputXmlPreFlight(intake(ids));
  assert.notEqual(preFlight.status, 'BLOCK', JSON.stringify(preFlight.preparation?.findings?.filter((f) => f.disposition === 'BLOCK')));
  if (!preFlight.solveAuthorized) preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (UXML check)', reason: 'UXML phase 2 check' });
  const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight, { requestedCaseIds: ids });
  const cases = new Map(state.execution.caseExecutions.map((row) => {
    assert.equal(row.executionStatus, 'QUALIFIED', `${row.caseId} qualified`);
    return [row.caseId, row.execution];
  }));
  return { preFlight, ids, cases };
}
const reaction = (execution, node, dof) => execution.reactions
  .filter((row) => row.nodeId.endsWith(`.N${node}`) && row.dof === dof).reduce((sum, row) => sum + row.value, 0);
const rows = (list) => JSON.stringify(list);
const sixPipes = (attributes) => Array.from({ length: 6 }, (_, i) => pipe(`B${i + 1}`, P(i * 1000, 0, 0), P((i + 1) * 1000, 0, 0), attributes));
const anchors = [support('A', P(0, 0, 0), 'ANCHOR'), support('B', P(6000, 0, 0), 'ANCHOR')];

// UXM-08 ---------------------------------------------------------------------
const hot = { 'TEMPERATURE-1': '120', 'TEMPERATURE-2': '150 C', 'TEMPERATURE-3': '140 F', 'HYDRO-PRESSURE': '1.5 MPA' };
const heated = convertUxmlToInputXml(makeUxml([...sixPipes(hot), ...anchors]));
assert.match(heated.content, /TEMP_EXP_C1="120\.000000" TEMP_EXP_C2="150\.000000" TEMP_EXP_C3="60\.000000" TEMP_EXP_C4="-1\.010100"/u);
assert.match(heated.content, /HYDRO_PRESSURE="1500\.000000"/u);
const run = solveAll(heated.content);
for (const id of ['IXP-WT', 'IXP-WT2', 'IXP-WT3', 'IXP-HYD']) assert.ok(run.ids.includes(id), `${id} built: ${run.ids.join(' ')}`);
const binding = run.preFlight.preparation.sourcePreparation.loadBindings[0];
const forces = [];
for (const [caseId, key] of [['IXP-WT', 'thermal'], ['IXP-WT2', 'thermal2'], ['IXP-WT3', 'thermal3']]) {
  const strain = binding[key].thermalStrain;
  const force = Math.abs(reaction(run.cases.get(caseId), 10, 'UX') - reaction(run.cases.get('IXP-W'), 10, 'UX'));
  close(force, E * AREA * strain, 1e-6, `${caseId} end force vs E·A·α·ΔT`);
  forces.push(`${caseId} ${(force / 1000).toFixed(1)} kN`);
}
assert.equal(binding.hydrotest.pressure, 1.5e6, 'hydrotest pressure 1.5 MPa');
const wetWeight = (7833 * AREA + 1000 * Math.PI / 4 * ID ** 2) * G;
close(binding.hydrotest.lineForcePerLength, wetWeight, 1e-3, 'hydrotest weight: pipe full of water');
const held = Math.abs(reaction(run.cases.get('IXP-HYD'), 10, 'UY') + reaction(run.cases.get('IXP-HYD'), 70, 'UY'));
close(held, binding.hydrotest.lineForcePerLength * 6, 1e-6, 'hydrotest: the anchors carry the water-filled pipe');
// T2 on half the line: InputXML carries a blank forward, so the rest is written at 21 °C.
const half = convertUxmlToInputXml(makeUxml([...sixPipes({}).map((p, i) => (i < 3 ? { ...p, attributes: { ...p.attributes, 'TEMPERATURE-2': '150' } } : p)), ...anchors]));
assert.equal((half.content.match(/TEMP_EXP_C2="21\.000000"/gu) ?? []).length, 3);
assert.ok(half.report.labelledDefaults.some((line) => /no TEMPERATURE-2 on some elements .* T2 = 21/u.test(line)));
assert.throws(() => convertUxmlToInputXml(makeUxml([...sixPipes({ 'PRESSURE-1': '1000', 'PRESSURE-2': '1200' }), ...anchors])), (error) => error.code === 'UXML_PRESSURE_CASE_UNSUPPORTED');
assert.doesNotThrow(() => convertUxmlToInputXml(makeUxml([...sixPipes({ 'PRESSURE-1': '1000', 'PRESSURE-2': '10 BAR' }), ...anchors])));
console.log(`LFEA-UXM-08 PASS T2, T3 and the hydrotest from the drawing: end forces = E·A·α·ΔT to 1e-6 (${forces.join(', ')}); hydrotest full of water at 1.5 MPa; a partial T2 is written in full; a P2 unlike P1 stops`);

// UXM-09 ---------------------------------------------------------------------
const bm1Xml = readFileSync(new URL('../benchmarks/LFEA/BM1/BM1_InputXML.xml', import.meta.url), 'utf8');
assert.equal(fixture('bm1-drawing.uxml'), bm1ToUxml(bm1Xml), 'bm1-drawing.uxml is what bm1-to-uxml.mjs writes');
const drawn = convertUxmlToInputXml(fixture('bm1-drawing.uxml'), { fileName: 'bm1-drawing.uxml' });
assert.deepEqual([drawn.report.elements, drawn.report.bends, drawn.report.rigids, drawn.report.reducers, drawn.report.restraints], [15, 2, 3, 1, 12]);
const original = runModel('BM1_InputXML.xml', bm1Xml);
const fromDrawing = runModel('bm1-drawing.uxml', drawn.content);
assert.deepEqual(fromDrawing.ids, original.ids);
const byId = new Map(fromDrawing.rows.map((row) => [row.checkId, row]));
assert.equal(fromDrawing.rows.length, original.rows.length);
let worst = 0;
for (const row of original.rows) {
  const other = byId.get(row.checkId);
  assert.ok(other, `${row.checkId} in the drawing's run`);
  const [a, b] = [row.codeResult.calculatedStress, other.codeResult.calculatedStress];
  worst = Math.max(worst, Math.abs(b - a) / Math.max(Math.abs(a), 1e5));
}
assert.ok(worst < 1e-6, `BM1 drawn vs BM1 InputXML: worst relative difference ${worst}`);
console.log(`LFEA-UXM-09 PASS BM1 drawn in the editor's layout matches BM1's own InputXML at all ${original.rows.length} B31.3 checks (cases ${original.ids.join(' ')}), worst difference ${worst.toExponential(1)}`);

// UXM-10 ---------------------------------------------------------------------
const restrained = (id, x, list, extra = {}) => support(id, P(x, 0, 0), 'CUSTOM', { 'ENGINEERING-RESTRAINTS': rows(list), ...extra });
const supports = convertUxmlToInputXml(makeUxml([...sixPipes({}), ...anchors,
  support('S1', P(1000, 0, 0), 'REST', { 'FRICTION-COEFFICIENT': '0.3' }),
  restrained('S2', 2000, [{ kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', gap: 3 }]),
  restrained('S3', 3000, [{ kind: 'STOP', frame: 'GLOBAL', direction: 'Y', stiffness: 500 }]),
  restrained('S4', 4000, [{ kind: 'STOP', frame: 'GLOBAL', direction: 'X', unilateral: true }]),
  restrained('S5', 5000, [{ kind: 'HOLD-DOWN', frame: 'GLOBAL', direction: 'Z', unilateral: true, sense: -1 }]),
  restrained('S6', 1500, [{ kind: 'SKEW', frame: 'GLOBAL', direction: 'CUSTOM', vector: { x: 0, y: 1, z: 2 }, stiffness: 200 }]),
  restrained('S7', 2500, [{ kind: 'VERTICAL', frame: 'PIPE', direction: 'LATERAL_2', reference: { x: 0, y: 1, z: 0 } }]),
]));
const written = Object.fromEntries([...supports.content.matchAll(/<RESTRAINT ([^>]*)\/>/gu)].map((m) => {
  const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/gu)].map((x) => [x[1], x[2]]));
  return [a.TAG, [a.TYPE, a.STIFFNESS, a.GAP, a.FRIC_COEF, a.XCOSINE, a.YCOSINE, a.ZCOSINE].join(' ')];
}));
const U = '-1.010100';
assert.equal(written.S1, `+Y ${U} ${U} 0.300000 0.000000 1.000000 0.000000`, 'rest with friction');
assert.equal(written.S2, `GUI ${U} 3.000000 ${U} 0.000000 0.000000 -1.000000`, 'guide with a 3 mm gap');
assert.equal(written.S3, `Z 5000.000000 ${U} ${U} 0.000000 0.000000 1.000000`, 'editor Y, 500 N/mm = 5000 N/cm');
assert.equal(written.S4, `+X ${U} ${U} ${U} 1.000000 0.000000 0.000000`, 'one-way along the editor +X');
assert.equal(written.S5, `-Y ${U} ${U} ${U} 0.000000 1.000000 0.000000`, 'one-way, sense -1 along the editor Z');
assert.equal(written.S6, `Y 2000.000000 ${U} ${U} 0.000000 0.894427191000 -0.447213595500`, 'skewed spring support');
assert.equal(written.S7, `Y ${U} ${U} ${U} 0.000000 1.000000 0.000000`, 'LATERAL_2 of a horizontal pipe is vertical');
assert.ok(supports.report.labelledDefaults.some((line) => line.includes('LFEA_UXML_ONE_WAY_ALONG_DIRECTION')));
assert.ok(supports.report.notes.some((line) => /skewed .* only with a stiffness/u.test(line)));
const supported = runModel('supports.xml', supports.content);
const named = JSON.stringify(prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName: 's.xml', content: supports.content }, { requestedCaseIds: ['IXP-W'] })).diagnostics);
for (const code of ['GENERIC_APPROX_GAP_CLOSED']) assert.ok(named.includes(code), `pre-flight names ${code}`);
console.log(`LFEA-UXM-10 PASS friction, a gap, a stiffness, +X and -Y one-way supports, a skewed spring and a LATERAL_2 are written as CAESAR writes them; the model runs (${supported.rows.length} checks) with LFEA's approximations named`);

// UXM-11 ---------------------------------------------------------------------
const middle = (list) => restrained('M', 3000, list);
const rigid = solveAll(convertUxmlToInputXml(makeUxml([...sixPipes({}), ...anchors, middle([{ kind: 'STOP', frame: 'GLOBAL', direction: 'Z', unilateral: false }])])).content);
const rigidLoad = reaction(rigid.cases.get('IXP-W'), 40, 'UY');
assert.ok(rigidLoad > 0, 'the rigid support carries weight');
const hangerUxml = makeUxml([...sixPipes({}), ...anchors, support('M', P(3000, 0, 0), 'SPRING')]);
const hangerXml = convertUxmlToInputXml(hangerUxml);
assert.match(hangerXml.content, /NOHGRS="1"/u);
assert.match(hangerXml.content, /<HANGER NUM="1" NODE="40\.000000" HGR_TYPE="-1\.010100" SPRING_RATE="-1\.010100" COLD_LOAD="-1\.010100" NUM_HANGERS="-1\.010100" TAG="M" GUID=""\/>/u);
const controller = new LinearPipingInputXmlSourceWorkflowController({ append() {} }, { createElement() {} }, {});
await controller.loadUxmlFile({ name: 'hanger.uxml', text: async () => hangerUxml });
const hanger = controller.getPreFlight().preparation.structuralPreparation.constraintBindings.find((row) => row.sourceKind === 'HANGER');
assert.ok(hanger, 'the drawn hanger reaches the structural preparation');
close(hanger.coldLoadTotal, rigidLoad, 1e-6, 'designed hanger load vs the rigid support in W');
const predefined = convertUxmlToInputXml(makeUxml([...sixPipes({}), ...anchors, middle([{ kind: 'SPRING', frame: 'GLOBAL', direction: 'Z', stiffness: 50, load: 4000 }])]));
assert.match(predefined.content, /SPRING_RATE="500\.000000" COLD_LOAD="4000\.000000" NUM_HANGERS="1\.000000"/u);
assert.notEqual(prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName: 'p.xml', content: predefined.content }, { requestedCaseIds: ['IXP-W'] })).status, 'BLOCK');
console.log(`LFEA-UXM-11 PASS a drawn spring is designed on the Source tab's path to ${hanger.coldLoadTotal.toFixed(1)} N, the W load of a rigid support there (${rigidLoad.toFixed(1)} N); a rate and load give a predefined spring (50 N/mm = 500 N/cm)`);
console.log('LFEA UXML phase 2 check PASS');
