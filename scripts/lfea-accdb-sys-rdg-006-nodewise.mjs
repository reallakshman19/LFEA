#!/usr/bin/env node
/**
 * A large CAESAR II export, compared node by node with CAESAR's own output:
 * support loads and displacements at every node both report. Local only, like
 * lfea-accdb-sys-rdg-006-check.mjs: the model is client data, not in git, and
 * this skips where it is absent.
 *
 *   node scripts/lfea-accdb-sys-rdg-006-nodewise.mjs            (about 80 minutes: the friction cases)
 *   node scripts/lfea-accdb-sys-rdg-006-nodewise.mjs --rows out.json
 *   node scripts/lfea-accdb-sys-rdg-006-nodewise.mjs --only IXP-WPT.   (the seismic cases only)
 *
 * Every support in the model has friction (mu 0.3). CAESAR gives both pairs:
 *   - friction-free, CASE 12 (SUS W+P1) and CASE 10 (OPE W+T1+P1): LFEA runs
 *     with its support friction switched off, as on the Model tab
 *     (src/workspace/lfea-support-friction-setting.js);
 *   - with friction, CASE 8 (SUS) and CASE 2 (OPE): LFEA runs with friction on,
 *     its default (src/lfea/support-friction.js). At +Y supports these carry
 *     about 0.03 and 0.34 of the vertical load sideways.
 *   - the other conditions (step 4 of docs/NEXT-5-STEPS.md), which CAESAR ran
 *     with friction: CASE 4 (OPE W+T2+P1), CASE 6 (OPE W+T3+P1) and CASE 1
 *     (HYD WW+HP), against IXP-WPT2, IXP-WPT3 and IXP-HYD with friction on.
 *   - the seismic cases (step 4 of docs/NEXT-5-STEPS-2026-12-06.md), CASE
 *     13-20 (OPE W+T1+P1 +/- U1 +/- U2, +/- U2 +/- U3, uniform loads in g),
 *     against IXP-WPT.PU1.PU2 ... IXP-WPT.MU2.PU3, friction-free as CAESAR
 *     ran them (no +Y-only support carries a sideways load there). They run
 *     with friction on, the default, which LFEA does not apply to them
 *     (LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE). Each
 *     reports its support loads' X and Z totals beside the vertical one.
 *
 * Conventions:
 *   - CAESAR's restraint summary is the load on the restraint; it is negated
 *     into the reaction on the pipe, this repository's convention.
 *   - CAESAR's node 70 row is the anchor that joins 70 to 71 (CNODE). LFEA
 *     joins the two nodes, so that load is inside the joint: left out.
 *   - A value is "outside" when it differs by more than 5% of CAESAR's value
 *     and by more than a floor: 0.5% of the largest support load in the case,
 *     or 1% of the largest translation.
 *
 * PASS_MARKS are only ever raised (docs/HANDOVER.md, rule 2).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { LinearPipingInputXmlSourceWorkflowController } from '../src/workspace/linear-piping-inputxml-source-workflow.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';

const MODEL = 'benchmarks/LFEA/CAESAR_ACCDB/SYS-RDG-006-2.accdb';
if (!existsSync(MODEL)) {
  console.log(JSON.stringify({ check: 'lfea-accdb-sys-rdg-006-nodewise', status: 'SKIPPED_MODEL_NOT_PRESENT', requiredModel: MODEL }));
  process.exit(0);
}
const rowsOut = process.argv.includes('--rows') ? process.argv[process.argv.indexOf('--rows') + 1] : null;
// --only <text>: run only the pairs whose key contains it (e.g. --only U for the seismic cases).
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
// CAESAR's seismic cases, W+T1+P1 with the uniform g-loads (U1 0.16 g in X,
// U2 0.107 g in Y, U3 0.16 g in Z), friction-free as CAESAR ran them: none of
// its 52 +Y-only supports carries a sideways load in CASE 13-20, as in CASE 10
// and 12 (step 4 of docs/NEXT-5-STEPS-2026-12-06.md). Run with support
// friction on, the app's default: LFEA solves these cases without it
// (LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE, owner decision 2026-12-07).
const SEISMIC = Object.freeze([
  ['PU1.PU2', 13], ['MU1.MU2', 14], ['PU1.MU2', 15], ['MU1.PU2', 16],
  ['PU2.PU3', 17], ['MU2.MU3', 18], ['PU2.MU3', 19], ['MU2.PU3', 20],
].map(([token, number]) => Object.freeze({
  key: `IXP-WPT.${token}`, caseId: `IXP-WPT.${token}`, cii: `CASE ${number} (OPE)`, friction: true,
})));
const ALL_PAIRS = Object.freeze([
  Object.freeze({ key: 'IXP-WP', caseId: 'IXP-WP', cii: 'CASE 12 (SUS)', friction: false }),
  Object.freeze({ key: 'IXP-WPT', caseId: 'IXP-WPT', cii: 'CASE 10 (OPE)', friction: false }),
  Object.freeze({ key: 'IXP-WP friction', caseId: 'IXP-WP', cii: 'CASE 8 (SUS)', friction: true }),
  Object.freeze({ key: 'IXP-WPT friction', caseId: 'IXP-WPT', cii: 'CASE 2 (OPE)', friction: true }),
  Object.freeze({ key: 'IXP-WPT2 friction', caseId: 'IXP-WPT2', cii: 'CASE 4 (OPE)', friction: true }),
  Object.freeze({ key: 'IXP-WPT3 friction', caseId: 'IXP-WPT3', cii: 'CASE 6 (OPE)', friction: true }),
  Object.freeze({ key: 'IXP-HYD friction', caseId: 'IXP-HYD', cii: 'CASE 1 (HYD)', friction: true }),
  ...SEISMIC,
]);
const PAIRS = only === null ? ALL_PAIRS : ALL_PAIRS.filter((pair) => pair.key.includes(only));
assert.ok(PAIRS.length > 0, `--only ${only} matches no pair.`);
const DEFAULT_CASES = Object.freeze(['IXP-W', 'IXP-WP', 'IXP-WPT']);
const JOINING_ANCHOR_NODE = '70';

/** Floors under which a case may not fall (counts of values inside tolerance). */
export const PASS_MARKS = Object.freeze({
  // Raised 2026-12-04 with Bourdon NONE (was 274 / 572 and 260 / 1060 with it on).
  'IXP-WP': Object.freeze({ reactionsInside: 288, displacementsInside: 1410 }),
  'IXP-WPT': Object.freeze({ reactionsInside: 276, displacementsInside: 1192 }),
  // Set 2026-12-05 with support friction (step 2 of docs/NEXT-5-STEPS.md).
  'IXP-WP friction': Object.freeze({ reactionsInside: 286, displacementsInside: 1478 }),
  'IXP-WPT friction': Object.freeze({ reactionsInside: 247, displacementsInside: 1375 }),
  // Set 2026-12-05 with the other conditions (step 4). IXP-WPT2 raised
  // 2026-12-06 (was 204 / 1030, stopped at the 60-solve cap): contacts are
  // rechecked once friction is within 10%, and it settles in 43 solves (step 2
  // of docs/NEXT-5-STEPS-2026-12-06.md).
  'IXP-WPT2 friction': Object.freeze({ reactionsInside: 237, displacementsInside: 1349 }),
  'IXP-WPT3 friction': Object.freeze({ reactionsInside: 249, displacementsInside: 1147 }),
  'IXP-HYD friction': Object.freeze({ reactionsInside: 286, displacementsInside: 1478 }),
  // Set 2026-12-07 with the uniform g-loads, friction-free as CAESAR ran them
  // (step 4 of docs/NEXT-5-STEPS-2026-12-06.md).
  'IXP-WPT.PU1.PU2': Object.freeze({ reactionsInside: 279, displacementsInside: 1510 }),
  'IXP-WPT.MU1.MU2': Object.freeze({ reactionsInside: 284, displacementsInside: 1482 }),
  'IXP-WPT.PU1.MU2': Object.freeze({ reactionsInside: 279, displacementsInside: 1509 }),
  'IXP-WPT.MU1.PU2': Object.freeze({ reactionsInside: 283, displacementsInside: 1482 }),
  'IXP-WPT.PU2.PU3': Object.freeze({ reactionsInside: 271, displacementsInside: 1498 }),
  'IXP-WPT.MU2.MU3': Object.freeze({ reactionsInside: 274, displacementsInside: 1414 }),
  'IXP-WPT.PU2.MU3': Object.freeze({ reactionsInside: 273, displacementsInside: 1413 }),
  'IXP-WPT.MU2.PU3': Object.freeze({ reactionsInside: 276, displacementsInside: 1497 }),
});

const bytes = readFileSync(MODEL);
const started = Date.now();
const controller = new LinearPipingInputXmlSourceWorkflowController({ append() {} }, { createElement() {} }, {});
await controller.loadAccdbFile({
  name: 'SYS-RDG-006-2.accdb',
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});
assert.equal(controller.error ?? '', '', `The model must load: ${controller.error}`);
// This model was run in CAESAR with Bourdon NONE (its installation default),
// chosen on the Model tab in the app (src/workspace/lfea-bourdon-setting.js).
controller.setBourdonMode('NONE');
assert.equal(controller.error ?? '', '', `Bourdon NONE must re-run the pre-flight: ${controller.error}`);
controller.setRequestedCaseIds([...new Set([...DEFAULT_CASES, ...PAIRS.map((pair) => pair.caseId)])]);
assert.equal(controller.error ?? '', '', `T2, T3 and the hydrotest must be built: ${controller.error}`);
let preFlight = controller.getPreFlight();
assert.notEqual(preFlight.status, 'BLOCK');
if (!preFlight.solveAuthorized) {
  preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Local node-by-node comparison with CAESAR.',
  });
}
// CASE 12 and CASE 10 are friction-free: support friction off, as on the Model tab.
// CASE 8, 2, 4, 6 and 1 carry friction: on, the default. CASE 13-20 run with
// it on too: LFEA solves the uniform-load cases friction-free by its own rule.
const states = new Map([false, true].filter((supportFriction) => PAIRS.some((pair) => pair.friction === supportFriction)).map((supportFriction) => {
  const requestedCaseIds = [...new Set([
    ...(supportFriction ? [] : DEFAULT_CASES),
    ...PAIRS.filter((pair) => pair.friction === supportFriction).map((pair) => pair.caseId),
  ])];
  const state = createLfeaNativeExecutionAuthority({ supportFriction }).run(preFlight, { requestedCaseIds });
  assert.equal(state.currentness, 'CURRENT', `All cases must solve: ${state.error ?? state.reason ?? ''}`);
  return [supportFriction, state];
}));
const output = await readAccdbNamedTables(new Uint8Array(bytes), ['OUTPUT_RESTRAINTS_SUMMARY', 'OUTPUT_DISPLACEMENTS'], []);

const label = (id) => String(id).match(/(\d+)\D*$/u)?.[1] ?? String(id);
const nodeOf = (row) => String(Math.round(row.NODE));
const byNode = (rows) => {
  const map = new Map();
  for (const row of rows) {
    const node = label(row.nodeId);
    if (!map.has(node)) map.set(node, {});
    map.get(node)[row.dof] = (map.get(node)[row.dof] ?? 0) + row.value;
  }
  return map;
};
const inside = (row, floor) => Math.abs(row.ours - row.cii) <= Math.max(0.05 * Math.abs(row.cii), floor);
const worst = (rows, count = 10) => [...rows].sort((a, b) => Math.abs(b.ours - b.cii) - Math.abs(a.ours - a.cii)).slice(0, count)
  .map((row) => `${row.node} ${row.dof}: LFEA ${row.ours.toFixed(1)}, CAESAR ${row.cii.toFixed(1)}${row.type ? ` [${row.type}]` : ''}`);

const report = {};
const allRows = {};
for (const { key, caseId, cii, friction } of PAIRS) {
  const state = states.get(friction);
  const execution = state.execution.caseExecutions.find((row) => row.caseId === caseId).execution;
  const activeSet = state.execution.unilateralActiveSet?.cases.find((row) => row.caseId === caseId) ?? null;
  const reactions = byNode(execution.reactions);
  const displacements = byNode(execution.displacement);
  const ciiRestraints = output.OUTPUT_RESTRAINTS_SUMMARY.rows.filter((row) => String(row.CASE).startsWith(cii));
  const ciiDisplacements = output.OUTPUT_DISPLACEMENTS.rows.filter((row) => String(row.CASE).startsWith(cii));
  assert.ok(ciiRestraints.length > 0 && ciiDisplacements.length > 0, `CAESAR ${cii} read.`);

  const support = [];
  for (const row of ciiRestraints) {
    const node = nodeOf(row);
    if (node === JOINING_ANCHOR_NODE) continue;
    const ours = reactions.get(node) ?? {};
    for (const [dof, field] of [['UX', 'FX'], ['UY', 'FY'], ['UZ', 'FZ']]) {
      support.push({ node, type: row.TYPE, dof, ours: ours[dof] ?? 0, cii: -row[field] });
    }
  }
  const supportFloor = 0.005 * Math.max(...support.map((row) => Math.abs(row.cii)));
  const plusY = support.filter((row) => row.dof === 'UY' && /\+Y/u.test(row.type) && !/ANC/u.test(row.type));

  const moved = [];
  for (const row of ciiDisplacements) {
    const ours = displacements.get(nodeOf(row));
    if (!ours) continue;
    for (const [dof, field] of [['UX', 'DX'], ['UY', 'DY'], ['UZ', 'DZ']]) {
      moved.push({ node: nodeOf(row), dof, ours: (ours[dof] ?? 0) * 1000, cii: row[field] });
    }
  }
  const movedFloor = 0.01 * Math.max(...moved.map((row) => Math.abs(row.cii)));
  const supportInside = support.filter((row) => inside(row, supportFloor)).length;
  const movedInside = moved.filter((row) => inside(row, movedFloor)).length;
  const sum = (rows, key, dof = 'UY') => Math.round(rows.filter((row) => row.dof === dof).reduce((total, row) => total + row[key], 0));

  report[key] = {
    caesarCase: cii,
    activeSet: activeSet && { status: activeSet.status, solves: activeSet.solveCount, liftedOff: activeSet.liftedOff.length },
    friction: activeSet?.friction && {
      status: activeSet.friction.status, solves: activeSet.friction.solveCount,
      stick: activeSet.friction.stickCount, slip: activeSet.friction.slipCount,
    },
    supportLoads: {
      values: support.length,
      inside: supportInside,
      floorN: Math.round(supportFloor),
      verticalN: { lfea: sum(support, 'ours'), caesar: sum(support, 'cii') },
      // The uniform loads' lateral share (zero in the other cases).
      horizontalN: {
        x: { lfea: sum(support, 'ours', 'UX'), caesar: sum(support, 'cii', 'UX') },
        z: { lfea: sum(support, 'ours', 'UZ'), caesar: sum(support, 'cii', 'UZ') },
      },
      liftedOff: {
        lfea: plusY.filter((row) => Math.abs(row.ours) < 0.5).map((row) => row.node),
        caesar: plusY.filter((row) => Math.abs(row.cii) < 0.5).map((row) => row.node),
      },
      worst: worst(support),
    },
    displacements: {
      nodes: new Set(moved.map((row) => row.node)).size,
      caesarNodes: new Set(ciiDisplacements.map(nodeOf)).size,
      values: moved.length,
      inside: movedInside,
      floorMm: +movedFloor.toFixed(3),
      worst: worst(moved),
    },
  };
  allRows[key] = { support, moved };
  if (SEISMIC.some((pair) => pair.key === key)) {
    assert.equal(activeSet?.friction?.status, 'UNIFORM_LOAD_FRICTION_FREE', `${key}: solved without friction, as CAESAR ran it.`);
  }
  const marks = PASS_MARKS[key];
  assert.ok(supportInside >= marks.reactionsInside, `${key}: ${supportInside} support values inside, mark ${marks.reactionsInside}.`);
  assert.ok(movedInside >= marks.displacementsInside, `${key}: ${movedInside} displacements inside, mark ${marks.displacementsInside}.`);
}
if (rowsOut) writeFileSync(rowsOut, JSON.stringify(allRows));
console.log(JSON.stringify({
  check: 'lfea-accdb-sys-rdg-006-nodewise', status: 'PASS', seconds: Math.round((Date.now() - started) / 1000), cases: report,
}, null, 1));
