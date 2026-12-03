#!/usr/bin/env node

/**
 * Real-code check for accdbTablesToCanonicalGeometry against the
 * deterministic fixture in accdb-to-canonical-geometry-fixture.mjs. Covers
 * the code paths the real BM_CII.ACCDB validation fixture could not (empty
 * INPUT_REDUCERS/INPUT_OFFSETS/INPUT_FORCMNT there) and regression-guards
 * the two real bugs found during development: the bend tangent-point
 * derivation (ACCDB's TO_NODE on a bend element is the theoretical
 * intersection point, not a tangent point, unlike InputXML) and the
 * "bars" pressure/stress unit token.
 */
import assert from 'node:assert/strict';
import { accdbTablesToCanonicalGeometry } from '../src/core/geometry/adapters/accdb-to-canonical-geometry.js';
import { buildAccdbFixtureTables, ACCDB_FIXTURE_ELEMENT_COUNT } from './accdb-to-canonical-geometry-fixture.mjs';

const tables = buildAccdbFixtureTables();
const geometry = accdbTablesToCanonicalGeometry(tables, { source: 'accdb-fixture-check' });

assert.equal(geometry.schemaVersion, 'canonical-geometry-v1');
assert.equal(geometry.unit, 'm');
assert.equal(geometry.nodes.length, 7);
assert.equal(geometry.segments.length, ACCDB_FIXTURE_ELEMENT_COUNT);
// This fixture deliberately includes an EOFF_PTR and a restraint CNODE
// (elements 6 / node 60) to exercise this adapter's fail-closed paths, so
// geometry.valid is expected to be false here -- assert exactly those two
// known errors are present and nothing else went wrong unexpectedly.
const errorDiagnostics = geometry.diagnostics.filter((d) => d.severity === 'error');
const errorCodes = errorDiagnostics.map((d) => d.code).sort();
assert.deepEqual(errorCodes, ['ACCDB_ELEMENT_OFFSET_NOT_SUPPORTED', 'ACCDB_RESTRAINT_CONNECTED_NODE_NOT_SUPPORTED'], `Unexpected error diagnostics: ${JSON.stringify(errorDiagnostics)}`);

const byId = Object.fromEntries(geometry.segments.map((segment) => [segment.meta.sourceElementId, segment]));

// Bend: correctly resolved from ACCDB's own intersection-point convention.
assert.equal(byId[1].type, 'BEND');
assert.ok(byId[1].meta.bendArcCentre, 'Expected a resolved bend arc centre.');
assert.ok(Math.abs(byId[1].meta.bendComputedRadius - 0.5) < 1e-6, 'Bend computed radius should match the declared 500mm radius.');

// Field inheritance: elements 2-6 declare sentinel/blank analysis fields
// and must inherit element 1's explicit values.
for (const elementId of [2, 3, 4, 6]) {
  const segment = byId[elementId];
  assert.equal(segment.diameter, byId[1].diameter, `Element ${elementId} should inherit diameter.`);
  assert.equal(segment.thickness, byId[1].thickness, `Element ${elementId} should inherit thickness.`);
  assert.equal(segment.meta.analysis.elasticModulus, byId[1].meta.analysis.elasticModulus, `Element ${elementId} should inherit elasticModulus.`);
}

// "bars" pressure/stress token (real CAESAR ACCDB label; regression guard
// for the plural-BARS fix in caesar-accdb-units.js).
assert.ok(Math.abs(byId[1].meta.analysis.pressure - 200000) < 1e-6, `Expected PRESSURE1=2 bars -> 200000 Pa, got ${byId[1].meta.analysis.pressure}`);
assert.ok(Math.abs(byId[1].meta.analysis.hydroPressure - 500000) < 1e-6, `Expected HYDRO_PRESSURE=5 bars -> 500000 Pa, got ${byId[1].meta.analysis.hydroPressure}`);
assert.ok(Math.abs(byId[1].meta.analysis.pipeDensity - 7833) < 1, `Expected PIPE_DENSITY 0.007833 kg/cu.cm -> ~7833 kg/m^3, got ${byId[1].meta.analysis.pipeDensity}`);
assert.ok(Math.abs(byId[1].meta.analysis.elasticModulus - 203390.7e6) < 1e3, `Expected MODULUS 203390.7 MPa -> Pa, got ${byId[1].meta.analysis.elasticModulus}`);

// Rigid (VALVE) classification + weight conversion.
assert.equal(byId[4].type, 'VALVE');
assert.equal(byId[4].meta.analysis.rigid.type, 'VALVE');
assert.ok(Math.abs(byId[4].meta.analysis.rigid.weight - 150) < 1e-6, 'Expected RIGID_WGT 150 N (unit N, factor 1).');

// Reducer geometry.
assert.equal(byId[5].type, 'PIPE');
assert.ok(byId[5].meta.reducer, 'Expected reducer geometry on element 5.');
assert.ok(Math.abs(byId[5].meta.reducer.toOuterDiameter - 0.0889) < 1e-6);
assert.ok(Math.abs(byId[5].meta.reducer.toWallThickness - 0.0055) < 1e-6);

// SIF: welding-tee classification + an undocumented type code disclosed,
// not guessed at.
assert.equal(byId[3].type, 'TEE');
const sifCodes = byId[3].meta.analysis.sifs.map((sif) => sif.typeCode).sort((a, b) => a - b);
assert.deepEqual(sifCodes, [3, 11]);
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_SIF_TYPE_UNCLASSIFIED'),
  'Expected an ACCDB_SIF_TYPE_UNCLASSIFIED diagnostic for the undocumented TYPE=11 code.',
);

// Element offset: a real geometry-changing field this adapter does not
// model -- must fail closed with an error diagnostic, not be silently
// dropped.
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_ELEMENT_OFFSET_NOT_SUPPORTED' && d.data?.sourceElementId === '6'),
  'Expected ACCDB_ELEMENT_OFFSET_NOT_SUPPORTED for element 6 (EOFF_PTR=1).',
);

// Forces/moments: retained as disclosed evidence, not silently compiled
// into a load.
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_FORCES_MOMENTS_PRESENT_NOT_COMPILED'),
  'Expected ACCDB_FORCES_MOMENTS_PRESENT_NOT_COMPILED for element 6 (FORCMNT_PTR=1).',
);

// Restraints.
const nodeById = Object.fromEntries(geometry.nodes.map((node) => [node.id, node]));
assert.equal(nodeById['10'].restraint, 'ANCHOR');
// RES_TYPEID 3 is CAESAR's two-way "Y" (the ACCDB's own RESTRAINT_TYPES table;
// see accdb-restraint-type-correspondence.js), so this node carries a real
// restraint kind. Before that correspondence existed every non-anchor ACCDB
// restraint read as UNKNOWN -- the model could not tell a support from
// nothing.
assert.equal(nodeById['40'].restraint, 'GUIDE');
const node40Restraint = nodeById['40'].meta.restraints[0];
assert.equal(node40Restraint.sourceTypeCode, '3', 'The raw ACCDB code is retained as evidence.');
assert.equal(node40Restraint.typeCode, '3', 'RES_TYPEID 3 corresponds to corrected type code 3 (two-way Y).');
assert.equal(node40Restraint.typeLabel, 'Y');

// A restraint kind outside CAESAR's RESTRAINT_TYPES table, or one this tool
// does not model, must fail closed: an omitted or misread support changes the
// load path and every reaction after it. ACCDB 8/9 are GUI/LIM -- the reverse
// of InputXML's 8/9 -- so guessing from the numbering is exactly what this
// must not do. (ACCDB 4 is Z, read through CAESAR's own table since
// 2026-12-03; scripts/lfea-accdb-generality-check.mjs covers every code.)
const unmappedTables = buildAccdbFixtureTables();
unmappedTables.INPUT_RESTRAINTS.rows[1] = { ...unmappedTables.INPUT_RESTRAINTS.rows[1], RES_TYPEID: 99 };
const unmappedGeometry = accdbTablesToCanonicalGeometry(unmappedTables, { source: 'accdb-fixture-check-unmapped-restraint' });
assert.equal(unmappedGeometry.valid, false, 'An unmapped restraint type must not produce valid geometry.');
assert.ok(
  unmappedGeometry.diagnostics.some((d) => d.severity === 'error'
    && d.code === 'ACCDB_RESTRAINT_TYPE_UNMAPPED' && d.data?.resTypeId === 99),
  "Expected ACCDB_RESTRAINT_TYPE_UNMAPPED for a restraint code outside CAESAR's table.",
);
const unsupportedTables = buildAccdbFixtureTables();
unsupportedTables.INPUT_RESTRAINTS.rows[1] = { ...unsupportedTables.INPUT_RESTRAINTS.rows[1], RES_TYPEID: 10 };
const unsupportedGeometry = accdbTablesToCanonicalGeometry(unsupportedTables, { source: 'accdb-fixture-check-unsupported-restraint' });
assert.equal(unsupportedGeometry.valid, false, 'A snubber must not produce valid geometry.');
assert.ok(
  unsupportedGeometry.diagnostics.some((d) => d.severity === 'error'
    && d.code === 'ACCDB_RESTRAINT_TYPE_NOT_SUPPORTED' && d.data?.sourceLabel === 'XSNB'),
  "Expected ACCDB_RESTRAINT_TYPE_NOT_SUPPORTED naming CAESAR's XSNB for RES_TYPEID 10.",
);
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_RESTRAINT_GAP_NOT_MODELED' && d.data?.nodeId === '40'),
  'Expected a disclosed, not-modeled GAP diagnostic for the node 40 restraint.',
);
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_RESTRAINT_CONNECTED_NODE_NOT_SUPPORTED' && d.data?.nodeId === '60'),
  'A restraint declaring CNODE changes the physical restraint target and must fail closed, not be silently ignored.',
);
assert.ok(
  geometry.diagnostics.some((d) => d.code === 'ACCDB_RESTRAINT_NODE_UNRESOLVED'),
  'Expected a warning for the restraint referencing an unresolved node (9999).',
);

// Density label spelling: CAESAR writes the same unit as "kg./cu.cm."
// (BM1/BM2/BM3) and as "kg.cu.cm." (BM4). Both must convert identically --
// keying the registry on one literal spelling made every BM4-style export
// report ACCDB_UNIT_TOKEN_UNSUPPORTED plus one
// ACCDB_UNIT_DECLARATION_REQUIRED per declared density field.
for (const label of ['kg.cu.cm.', 'kg. / cu.cm.', 'KG/CU.CM.']) {
  const tablesForLabel = buildAccdbFixtureTables();
  tablesForLabel.INPUT_UNITS.rows[0] = {
    ...tablesForLabel.INPUT_UNITS.rows[0],
    PIPE_DENSITY: label, INSUL_DENSITY: label, FLUID_DENSITY: label,
  };
  const geometryForLabel = accdbTablesToCanonicalGeometry(tablesForLabel, { source: 'accdb-fixture-check-density-label' });
  const unitErrors = geometryForLabel.diagnostics.filter((d) => d.severity === 'error' && d.code.startsWith('ACCDB_UNIT_'));
  assert.deepEqual(unitErrors, [], `Density label "${label}" must convert without unit diagnostics: ${JSON.stringify(unitErrors)}`);
  const element1 = geometryForLabel.segments.find((segment) => segment.meta.sourceElementId === '1');
  assert.ok(Math.abs(element1.meta.analysis.pipeDensity - 7833) < 1, `Density label "${label}" should convert 0.007833 to ~7833 kg/m^3, got ${element1.meta.analysis.pipeDensity}`);
}

// Unsupported density token must fail closed (an error diagnostic, and the
// geometry marked invalid), not silently guess at an unconfirmed factor.
// (This used "LB./CU.FT.", which CAESAR does write and which reads since
// 2026-12-03; a token no units file writes keeps the guard. The fixture has
// no CPDENS conversion factor to fall back to, as an old export would not.)
const badTables = buildAccdbFixtureTables();
badTables.INPUT_UNITS.rows[0] = { ...badTables.INPUT_UNITS.rows[0], PIPE_DENSITY: 'SLUG./CU.FT.' };
const badGeometry = accdbTablesToCanonicalGeometry(badTables, { source: 'accdb-fixture-check-bad-density' });
assert.equal(badGeometry.valid, false, 'An unsupported density token must not produce valid geometry.');
assert.ok(
  badGeometry.diagnostics.some((d) => d.severity === 'error' && d.code === 'ACCDB_UNIT_TOKEN_UNSUPPORTED'),
  'Expected ACCDB_UNIT_TOKEN_UNSUPPORTED for an unrecognized density token.',
);

console.log(JSON.stringify({
  check: 'accdb-to-canonical-geometry',
  status: 'PASS',
  nodeCount: geometry.nodes.length,
  segmentCount: geometry.segments.length,
  diagnosticCount: geometry.diagnostics.length,
}));
