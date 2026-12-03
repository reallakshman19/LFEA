#!/usr/bin/env node
/**
 * Three labelled defaults that let a large CAESAR export run (2026-12-03):
 *
 *   1. LFEA_CONNECTED_ANCHOR_AS_RIGID_JOINT: a rigid anchor whose CNODE names
 *      a node at the same point joins the two nodes (accdb-connected-anchors.js).
 *      Any other CNODE restraint still stops the model.
 *   2. Carbon-steel thermal default: every CAESAR carbon and C-Mn steel takes
 *      the back-calculated A106 B curve (lfea-thermal-default.js). A material
 *      with no coefficient no longer throws: the thermal case is not built, and
 *      the weight and sustained cases still are.
 *   3. LFEA_TEE_FLEXIBILITY_FIRST_END_ONLY: an element with a welding tee at
 *      each end keeps B31J tee flexibility at its first tee and joins the
 *      other rigidly (tee-at-both-ends.js), where the tee stage used to stop.
 *
 * Cases 1 and 2 are BM4_L edited in memory; case 3 is a two-tee model built
 * here and run through the production tee stage. Runs in CI.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import {
  LFEA_ACCDB_MODEL_TABLES, createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource,
} from '../src/workspace/lfea-accdb-source.js';
import { accdbTablesToCanonicalGeometry } from '../src/core/geometry/adapters/accdb-to-canonical-geometry.js';
import { ACCDB_CONNECTED_ANCHOR_LABELLED_DEFAULT } from '../src/core/geometry/adapters/accdb-connected-anchors.js';
import {
  TEE_AT_BOTH_ENDS_LABELLED_DEFAULT, diagnoseTeesAtBothEnds, teesAtBothEnds,
} from '../src/core/geometry/adapters/tee-at-both-ends.js';
import { parseAccdbModelHealthSource } from '../src/core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { resolveInputXmlDefaultThermalInput } from '../src/core/linear-piping-analysis-consumer/inputxml-thermal-default.js';
import { compileInputXmlProductionBranchModifiers } from '../src/core/linear-piping-analysis-consumer/inputxml-production-branch-modifiers.js';
import { sealInputXmlProductionBranchFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-branch-factor-authority.js';
import {
  LFEA_CARBON_STEEL_MATERIALS, LFEA_THERMAL_DEFAULT_BASIS, lfeaThermalBasisLabel,
} from '../src/workspace/lfea-thermal-default.js';
import { lfeaDefaultRequestedCaseIds } from '../src/workspace/lfea-default-case-selection.js';
import { hasPlainLanguage } from '../src/workspace/lfea-finding-plain-language.js';
import { lfeaFindingSuggestedAction } from '../src/workspace/lfea-finding-suggested-action.js';
import { materialResolution, sectionResolution } from './lfea-b3.2-piping-component-fixtures.mjs';

const SENTINEL = -1.0101000070571899;
const bytes = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const tables = await readAccdbNamedTables(bytes, LFEA_ACCDB_MODEL_TABLES, []);
const rows = (t, name) => t[name].rows;
const edited = (mutate) => {
  const copy = structuredClone(tables);
  mutate(copy);
  return copy;
};
const geometryOf = (t) => accdbTablesToCanonicalGeometry(t, { source: 'cnode-tee-thermal-check' });
const codes = (geometry) => geometry.diagnostics.map((d) => d.code);
const errors = (geometry) => geometry.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
const nodeIds = (geometry) => geometry.nodes.map((n) => String(n.id)).sort();
const restraintCount = (geometry) => geometry.nodes.reduce((sum, n) => sum + (n.meta.restraints?.length ?? 0), 0);
const baseline = geometryOf(tables);
assert.deepEqual(errors(baseline), []);
assert.ok(!codes(baseline).includes('ACCDB_CONNECTED_ANCHOR_JOINED'));
assert.ok(!codes(baseline).includes('TEE_FLEXIBILITY_AT_ONE_END_ONLY'), 'BM4_L has no element between two tees.');

// --- 1. CNODE anchors --------------------------------------------------------
// An inline pipe: its start node is shared with the element before it. The
// edit renumbers that start to a new node at the same point, and ties the two
// together with an anchor whose CNODE names the new node, as CAESAR writes a
// nozzle-to-vessel or pipe-to-pipe tie.
const elementRows = rows(tables, 'INPUT_BASIC_ELEMENT_DATA');
const plain = (r) => !(r.BEND_PTR > 0) && !(r.RIGID_PTR > 0) && !(r.REDUCER_PTR > 0);
const degree = new Map();
for (const r of elementRows) for (const n of [r.FROM_NODE, r.TO_NODE]) degree.set(n, (degree.get(n) ?? 0) + 1);
const restrained = new Set(rows(tables, 'INPUT_RESTRAINTS').map((r) => r.NODE_NUM));
const index = elementRows.findIndex((r) => plain(r) && degree.get(r.FROM_NODE) === 2 && !restrained.has(r.FROM_NODE));
const node = elementRows[index].FROM_NODE;
const NEW_NODE = 29990;
const tied = (typeId, overrides = {}, renumber = true) => edited((t) => {
  const element = rows(t, 'INPUT_BASIC_ELEMENT_DATA')[index];
  if (renumber) {
    const coordinates = rows(t, 'INPUT_NODAL_COORDINATES').find((r) => r.FROM_NODE === node && r.TO_NODE === element.TO_NODE);
    coordinates.FROM_NODE = NEW_NODE;
    element.FROM_NODE = NEW_NODE;
  }
  const template = rows(t, 'INPUT_RESTRAINTS')[0];
  rows(t, 'INPUT_RESTRAINTS').push({
    ...template, REST_PTR: rows(t, 'INPUT_RESTRAINTS').length + 1, NODE_NUM: node, RES_TYPEID: typeId,
    STIFFNESS: SENTINEL, GAP: SENTINEL, FRIC_COEF: SENTINEL, CNODE: NEW_NODE, RES_TAG: '', ...overrides,
  });
});
const joined = geometryOf(tied(1));
assert.equal(joined.valid, true, `A coincident CNODE anchor must read: ${JSON.stringify(errors(joined))}`);
assert.deepEqual(errors(joined), []);
const join = joined.diagnostics.find((d) => d.code === 'ACCDB_CONNECTED_ANCHOR_JOINED');
assert.equal(join.disposition, 'CONDITIONAL', 'Joining two nodes is accepted before the run.');
assert.deepEqual(join.data.joins.map((row) => [row.nodeId, row.connectedNode, row.restraintType, row.separationMetres]),
  [[String(node), String(NEW_NODE), 'ANC', 0]]);
assert.equal(join.data.labelledDefault, ACCDB_CONNECTED_ANCHOR_LABELLED_DEFAULT);
assert.match(join.data.review, /^NOT ENGINEER-REVIEWED/u);
assert.deepEqual(nodeIds(joined), nodeIds(baseline), 'The joined model has the same nodes as BM4_L: the anchor node keeps its number.');
assert.equal(joined.segments.length, baseline.segments.length);
assert.equal(restraintCount(joined), restraintCount(baseline), 'The joining anchor is not a support.');
// The model-health source reads the same join from the same tables.
const bundle = parseAccdbModelHealthSource(tied(1), { source: 'cnode-tee-thermal-check', fileName: 'probe.ACCDB' });
assert.deepEqual(errors(bundle.geometry), []);
assert.ok(!JSON.stringify(bundle.elementRecords).includes(String(NEW_NODE)), 'No element record keeps the joined node.');

// Anything else with a CNODE still stops, and nothing is joined.
for (const [label, model] of [
  ['a guide (Y) to a coincident node', tied(3)],
  ['an anchor with a stiffness', tied(1, { STIFFNESS: 1e6 })],
  ['an anchor to a node elsewhere', tied(1, { CNODE: elementRows[index].TO_NODE }, false)],
]) {
  const geometry = geometryOf(model);
  assert.equal(geometry.valid, false, `${label} must stop the model.`);
  assert.ok(errors(geometry).includes('ACCDB_RESTRAINT_CONNECTED_NODE_NOT_SUPPORTED'), `${label}: ${JSON.stringify(errors(geometry))}`);
  assert.ok(!codes(geometry).includes('ACCDB_CONNECTED_ANCHOR_JOINED'), `${label} is not joined.`);
}

// --- 2. Carbon-steel thermal default ----------------------------------------
// The numbers and names are CAESAR's own (src/master-data/PCF_MAT_MAP.txt).
const caesarNames = new Map(readFileSync('src/master-data/PCF_MAT_MAP.txt', 'utf8').split(/\r?\n/u)
  .map((line) => line.trim().match(/^(\d+)\s+(\S+)/u)).filter(Boolean).map((m) => [Number(m[1]), m[2]]));
for (const [number, name] of Object.entries(LFEA_CARBON_STEEL_MATERIALS)) {
  assert.equal(caesarNames.get(Number(number)), name, `CAESAR material ${number} is ${caesarNames.get(Number(number))}, not ${name}.`);
}
const T1 = 393.15;
const a106 = resolveInputXmlDefaultThermalInput(LFEA_THERMAL_DEFAULT_BASIS, 106, T1);
for (const number of Object.keys(LFEA_CARBON_STEEL_MATERIALS)) {
  const resolved = resolveInputXmlDefaultThermalInput(LFEA_THERMAL_DEFAULT_BASIS, Number(number), T1);
  assert.equal(resolved?.payload?.coefficientPerKelvin ?? resolved?.coefficientPerKelvin, a106?.payload?.coefficientPerKelvin ?? a106?.coefficientPerKelvin,
    `Carbon steel ${number} takes the A106 B curve.`);
}
assert.equal(resolveInputXmlDefaultThermalInput(LFEA_THERMAL_DEFAULT_BASIS, 9999, T1), null, 'An unknown material keeps no default.');

const preFlightOf = async (mutate, requestedCaseIds) => {
  const source = await readLfeaAccdbSource(
    { name: 'THERMAL.ACCDB', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
    { readTables: async (b, names, log) => { const read = structuredClone(await readAccdbNamedTables(b, names, log)); mutate(read); return read; } },
  );
  return prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds }));
};
const thermalRows = (preFlight) => preFlight.preparation.sourcePreparation.loadBindings.map((row) => row.thermal).filter((row) => row?.active);
const baseThermal = thermalRows(await preFlightOf(() => {}, ['IXP-W']));
// BM4_L restated as A516-60 plate (381), as a vessel shell would be.
const a516 = await preFlightOf((t) => { for (const r of rows(t, 'INPUT_BASIC_ELEMENT_DATA')) if (r.MATERIAL_NUM > 0) r.MATERIAL_NUM = 381; }, ['IXP-W']);
assert.deepEqual(thermalRows(a516).map((row) => [row.status, row.coefficientPerKelvin]),
  baseThermal.map((row) => [row.status, row.coefficientPerKelvin]), 'A516-60 heats exactly as A106 B.');

// One element of a material with no coefficient: no exception, no thermal case.
const unknown = (t) => { rows(t, 'INPUT_BASIC_ELEMENT_DATA')[5].MATERIAL_NUM = 9999; };
const weightOnly = await preFlightOf(unknown, ['IXP-W']);
assert.equal(thermalRows(weightOnly).filter((row) => row.status !== 'RESOLVED').length, 1);
const defaults = lfeaDefaultRequestedCaseIds(weightOnly);
assert.deepEqual(defaults, ['IXP-W', 'IXP-WP'], 'The app requests weight and sustained, and no operating case.');
const partial = await preFlightOf(unknown, defaults);
assert.notEqual(partial.status, 'BLOCK', 'Partial thermal coverage must not stop weight and sustained.');
const ledger = partial.preparation.physicalPreparation.loadLedger;
const thermalLedger = (Array.isArray(ledger) ? ledger : ledger.rows).filter((row) => /^IXLOAD:THERMAL:/u.test(row.ledgerId));
assert.ok(thermalLedger.every((row) => row.disposition === 'BLOCKED' && row.primitiveIds.length === 0),
  'No thermal row claims a primitive that was not built.');
const limitationCount = (code) => thermalLedger.filter((row) => row.limitationCode === code).length;
assert.equal(limitationCount('THERMAL_EXPANSION_AUTHORITY_UNRESOLVED'), 1, 'The element with no coefficient says so.');
assert.equal(limitationCount('THERMAL_CASE_NOT_BUILT_INCOMPLETE_COVERAGE'), thermalLedger.length - 1,
  'Every other element says why its thermal load is not applied.');
assert.match(lfeaThermalBasisLabel(partial), /1 with no thermal coefficient for their material, so no T1 case is built/u);

// --- 3. A welding tee at each end of one element ----------------------------
// L - J1 - J2 - R is the header; B1 branches at J1 along +Y and B2 at J2
// along +Z, so the two tees do not share a plane. S2 has a tee at each end.
const material = materialResolution();
const section = sectionResolution();
const nodes = [['L', 9, 20, 30], ['J1', 10, 20, 30], ['J2', 11, 20, 30], ['R', 12, 20, 30], ['B1', 10, 21, 30], ['B2', 11, 20, 31]]
  .map(([id, x, y, z]) => ({ id, x, y, z }));
const sif = (nodeId) => ({ nodeId, typeCode: 3, inPlane: 1.5, outOfPlane: 1.2 });
const segments = [['S1', 'L', 'J1', ['J1']], ['S2', 'J1', 'J2', ['J1', 'J2']], ['S3', 'J1', 'B1', []], ['S4', 'J2', 'R', []], ['S5', 'J2', 'B2', ['J2']]]
  .map(([id, startNodeId, endNodeId, sifs]) => ({ id, type: sifs.length ? 'TEE' : 'PIPE', startNodeId, endNodeId, meta: { analysis: { sifs: sifs.map(sif) } } }));
const compiled = compileInputXmlProductionBranchModifiers({
  sourcePreparation: {
    sourceBundleSemanticHash: 'fnv1a64:6000000000000002',
    normalizedGeometry: { unit: 'm', nodes, segments },
    segmentBindings: segments.map((row, i) => ({
      segmentId: row.id, sourceIndex: i, materialResolutionSemanticHash: material.semanticHash,
      physicalSectionSemanticHash: section.semanticHash, analysisSectionSemanticHash: section.semanticHash,
    })),
    materialResolutions: [material],
    sectionResolutions: [section],
  },
  structuralPreparation: {
    segmentBindings: segments.map((row, i) => ({
      sourceSegmentId: row.id, segmentId: row.id, elementId: `E${i + 1}`, bendChordOf: null, retopologyRole: 'UNCHANGED',
    })),
  },
  factorAuthority: sealInputXmlProductionBranchFactorAuthority({
    authorityId: 'TEE-AT-BOTH-ENDS-CHECK', editionProfileId: 'B31_3_2022_B31J_2017',
    sourceId: 'TEE-AT-BOTH-ENDS-CHECK', sourceRevision: '01',
  }),
});
assert.deepEqual(compiled.junctions.map((row) => row.junctionNodeId), ['J1', 'J2'], 'Both tees are solved; the stage no longer stops.');
assert.equal(compiled.modifierByElementId.size, 5, 'One modifier per element.');
assert.equal(compiled.modifierByElementId.get('E2').junctionNodeId, 'J1', 'S2 keeps its flexibility at the first tee.');
assert.deepEqual(compiled.rigidJoins.map((row) => ({ ...row })), [{ elementId: 'E2', junctionNodeId: 'J2', flexibleAtNodeId: 'J1' }]);
// The import finding names the same element and the same ends.
const named = teesAtBothEnds(segments);
assert.deepEqual(named.map((row) => [row.segmentId, row.flexibleAtNodeId, row.rigidAtNodeId]), [['S2', 'J1', 'J2']]);
const diagnostics = [];
diagnoseTeesAtBothEnds(segments, diagnostics);
assert.equal(diagnostics.length, 1);
assert.equal(diagnostics[0].code, 'TEE_FLEXIBILITY_AT_ONE_END_ONLY');
assert.equal(diagnostics[0].disposition, 'CONDITIONAL');
assert.equal(diagnostics[0].data.labelledDefault, TEE_AT_BOTH_ENDS_LABELLED_DEFAULT);
assert.match(diagnostics[0].data.review, /^NOT ENGINEER-REVIEWED/u);
// Node order is ASCII, as the stage's: '1050' comes before '990'.
const numbered = segments.map((row) => JSON.parse(JSON.stringify(row).replaceAll('"J1"', '"990"').replaceAll('"J2"', '"1050"')));
assert.deepEqual(teesAtBothEnds(numbered).map((row) => [row.flexibleAtNodeId, row.rigidAtNodeId]), [['1050', '990']]);
// A TYPE 3 SIF where only two elements meet is an override, not a tee.
assert.deepEqual(teesAtBothEnds(segments.filter((row) => row.id !== 'S5')), []);
const none = [];
diagnoseTeesAtBothEnds(segments.filter((row) => row.id !== 'S5'), none);
assert.deepEqual(none, [], 'No finding when no element has a tee at each end.');

// --- Every new code reads in plain language, with an action -----------------
for (const code of ['ACCDB_CONNECTED_ANCHOR_JOINED', 'TEE_FLEXIBILITY_AT_ONE_END_ONLY']) {
  assert.ok(hasPlainLanguage(code), `${code} needs plain-language text.`);
  assert.ok(lfeaFindingSuggestedAction(code), `${code} needs a suggested action.`);
}

console.log(JSON.stringify({
  check: 'lfea-cnode-tee-thermal-defaults',
  status: 'PASS',
  joinedAnchor: { nodeId: String(node), connectedNode: String(NEW_NODE) },
  carbonSteelMaterials: Object.keys(LFEA_CARBON_STEEL_MATERIALS).length,
  partialThermalCases: partial.preparation.requestedCaseIds,
  rigidJoins: compiled.rigidJoins.length,
}));
