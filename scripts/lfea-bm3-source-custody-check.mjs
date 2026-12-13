import assert from 'node:assert/strict';
import { buildAccdbFixtureTables } from './accdb-to-canonical-geometry-fixture.mjs';
import { accdbTablesToCanonicalGeometry } from '../src/core/geometry/adapters/accdb-to-canonical-geometry.js';
import { parseAccdbModelHealthSource } from '../src/core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { readLfeaAccdbJobProfile } from '../src/workspace/lfea-accdb-job-profile.js';

const sourceSha256 = 'a'.repeat(64);
const fileName = 'synthetic-falsifier.accdb';
const fixtures = () => structuredClone(buildAccdbFixtureTables());
const wrap = (tables) => ({ tables, sha256: sourceSha256, fileName,
  sourceBundle: parseAccdbModelHealthSource(tables, { fileName }) });
const config = (data) => JSON.stringify({ schema: 'lfea-accdb-job-profile/v1', sourceSha256,
  evidence: 'Independent synthetic fixture; no engineering defaults implied', ...data });
const read = (data, source) => readLfeaAccdbJobProfile(config(data), source);

const points = fixtures();
let incoming = points.INPUT_NODAL_COORDINATES.rows.find((row) => row.TO_NODE === 20);
let outgoing = points.INPUT_NODAL_COORDINATES.rows.find((row) => row.FROM_NODE === 20);
incoming.TO_NODE_X = Math.fround(8191);
outgoing.FROM_NODE_X = Math.fround(8191 + 2 ** -10);
const canonical = (tables) => accdbTablesToCanonicalGeometry(tables).nodes.find((node) => node.id === '20');
const result = canonical(points);
assert.ok(Math.abs(result.x - 8.191) < 1e-12);
points.INPUT_NODAL_COORDINATES.rows.reverse();
assert.equal(canonical(points).x, result.x);
outgoing.FROM_NODE_X += 3.2;
assert.throws(() => canonical(points), /inconsistent coordinates/);

const tables = fixtures();
tables.INPUT_BENDS.rows[0].KFACTOR = 2.123;
tables.INPUT_BASIC_ELEMENT_DATA.rows[0].PRESSURE2 = 30;
const end = tables.INPUT_BASIC_ELEMENT_DATA.rows[0].TO_NODE;
tables.INPUT_BASIC_ELEMENT_DATA.rows[0].DISP_PTR = 451;
tables.INPUT_DISPLMNT = { rows: [{ DISP_PTR: 451, DISP_NUM: 1, NODE_NUM: end, VECTOR_NUM: 2, DX: 4 }] };
const src = wrap(tables);
assert.equal(src.sourceBundle.geometry.segments[0].meta.accdbDeclaredBendFlexibility, 2.123);
assert.equal(src.sourceBundle.elementRecords[0].fieldEvidence.PRESSURE2.canonicalValue, 3000000);
assert.throws(() => read({ sourceSha256: 'b'.repeat(64), prescribedZeroD1: [{ node: end, pointer: 451 }] }, src), /SHA-256/);
assert.throws(() => read({ prescribedZeroD1: [{ node: 8675, pointer: 451 }] }, src), /exactly one/);
const p = read({ prescribedZeroD1: [{ node: end, pointer: 451 }] }, src);
assert.equal(tables.INPUT_DISPLMNT.rows.length, 1);
assert.deepEqual(p.source.tables.INPUT_DISPLMNT.rows.map(({ VECTOR_NUM, DX }) => [VECTOR_NUM, DX]), [[2, 4], [1, 0]]);
assert.throws(() => read({ prescribedZeroD1: [{ node: end, pointer: 451 }, { node: end, pointer: 451 }] }, src), /populated vector/);
assert.throws(() => read({ thermal: { sourceId: 'a', sourceRevision: '1', installationTemperature: 294, meanCoefficientCurveByMaterial: { 106: [[400, 0.000012], [399, 0.000013]] } } }, src), /ascending/);
console.log('BM3 source-custody falsifiers PASS');

import { compileFixtureElement, sealedDistributedLoad, axisResult } from './lfea-b3.1-frame-element-fixtures.mjs';
import { augmentBranchRigidUniformLoad } from '../src/core/linear-piping-analysis-consumer/inputxml-branch-element-augmentation.js';

const uniform = sealedDistributedLoad({
  startIntensity: { fx: 0, fy: -120, fz: 0 }, endIntensity: { fx: 0, fy: -120, fz: 0 },
});
const triad = axisResult([0, 0, 0], [2, 0, 0]).axes;
for (const junctionEnd of ['I', 'J']) {
  const arm = junctionEnd === 'I' ? 0.25 : -0.25;
  const base = junctionEnd === 'I' ? 0 : 6;
  const rigidOffsets = { I: null, J: null, [junctionEnd]: { x: arm, y: 0, z: 0 } };
  const old = compileFixtureElement({ rigidOffsets, distributedLoads: [uniform] });
  const fixed = augmentBranchRigidUniformLoad(old, { junctionEnd, rigidOffset: [arm, 0, 0] }, [uniform], triad);
  const delta = fixed.equivalentLoadVector.global.map((value, i) => value - old.equivalentLoadVector.global[i]);
  const expected = Array(12).fill(0);
  expected[base + 1] = -30;
  expected[base + 5] = -30 * arm / 2;
  delta.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-10));
  assert.deepEqual(fixed.globalStiffness, old.globalStiffness);
  assert.equal(augmentBranchRigidUniformLoad(old, { junctionEnd, rigidOffset: [arm, 0, 0] }, [], triad).semanticHash, old.semanticHash);
}
console.log('BM3 uniform tee offset force and moment PASS at both ends');


assert.equal(src.sourceBundle.geometry.segments[0].meta.analysis.includeRigidTeeLoad, undefined);
const teeProfile = read({ includeRigidTeeLoad: true }, src);
assert.equal(teeProfile.source.sourceBundle.geometry.segments[0].meta.analysis.includeRigidTeeLoad, true);
assert.throws(() => read({ includeRigidTeeLoad: 'yes' }, src), /explicit true or false/);
