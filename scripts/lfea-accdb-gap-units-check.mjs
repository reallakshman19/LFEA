#!/usr/bin/env node
/**
 * A restraint GAP from an ACCDB file reaches the solver in metres.
 *
 * An ACCDB source bundle declares lengthUnit 'm' because its node coordinates
 * are converted. Its raw restraint attributes are not: GAP stays in the file's
 * own unit ("mm."). The gap solver read GAP against 'm', so a 3 mm guide gap
 * became 3 m. No gap ever closed, every gapped guide and limit stop carried
 * nothing, and a large CAESAR export drifted 22 mm sideways under its own
 * weight where CAESAR moves 1.5 mm (2026-12-04). BM4_L declares no gaps, so
 * nothing in CI saw it.
 *
 * Checked here:
 *   - sourceRawLengthToSiFactor reads ACCDB's declared length unit, and an
 *     InputXML bundle's one unit, as before;
 *   - BM4_L with a 3 mm gap on one support gives the gap solver 0.003 m.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { sourceRawLengthToSiFactor } from '../src/core/linear-piping-analysis-consumer/restraint-spring-rate.js';
import { lfeaUnilateralCandidates } from '../src/lfea/unilateral-active-set.js';

// --- The factor --------------------------------------------------------------
const accdb = (length) => ({ sourceKind: 'ACCDB', unitSystem: { lengthUnit: 'm', declared: { length } } });
assert.equal(sourceRawLengthToSiFactor(accdb('mm.')), 1e-3, 'ACCDB "mm." raw lengths are millimetres.');
assert.equal(sourceRawLengthToSiFactor(accdb('in.')), 0.0254, 'ACCDB "in." raw lengths are inches.');
assert.equal(sourceRawLengthToSiFactor(accdb('furlong')), null, 'An unknown ACCDB length label resolves to nothing.');
assert.equal(sourceRawLengthToSiFactor({ unitSystem: { lengthUnit: 'mm', declared: true } }), 1e-3, 'InputXML keeps its one unit.');
assert.equal(sourceRawLengthToSiFactor({ unitSystem: { lengthUnit: 'in', declared: false } }), 0.0254);
assert.equal(sourceRawLengthToSiFactor(null), null);

// --- BM4_L with a 3 mm gap -----------------------------------------------------
const bytes = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const GUIDE = 8; // CAESAR GUI
const preFlightOf = async (mutate) => {
  const source = await readLfeaAccdbSource(
    { name: 'GAP.ACCDB', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
    { readTables: async (b, names, log) => { const read = structuredClone(await readAccdbNamedTables(b, names, log)); mutate(read); return read; } },
  );
  return prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds: ['IXP-W'] }));
};
let gappedNode = null;
const preFlight = await preFlightOf((tables) => {
  const row = tables.INPUT_RESTRAINTS.rows.find((r) => r.RES_TYPEID === GUIDE && !(r.CNODE > 0));
  assert.ok(row, 'BM4_L has a guide to gap.');
  assert.equal(tables.INPUT_UNITS.rows[0].LENGTH, 'mm.');
  row.GAP = 3;
  gappedNode = String(Math.round(row.NODE_NUM));
});
assert.notEqual(preFlight.status, 'BLOCK', 'A gapped support does not stop the model.');
const sourceBundle = preFlight.diagnostics?.sourceBundle;
assert.equal(sourceBundle?.sourceKind, 'ACCDB');
const gapped = lfeaUnilateralCandidates(preFlight.preparation, sourceBundle).candidates
  .filter((row) => row.sourceNodeId === gappedNode && row.kind !== 'ONE_WAY');
assert.equal(gapped.length, 1, `One gapped candidate at node ${gappedNode}.`);
assert.ok(Math.abs(gapped[0].gap - 0.003) < 1e-12, `A 3 mm gap reaches the solver as 0.003 m, not ${gapped[0].gap} m.`);

console.log(JSON.stringify({ check: 'lfea-accdb-gap-units', status: 'PASS', node: gappedNode, gapMetres: gapped[0].gap }));
