#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { semanticHash } from '../src/core/shared-piping-model/canonical-json.js';
import { frameLocalStiffness } from '../src/core/linear-fea-frame-element/index.js';
import {
  REDUCER_CANDIDATE_PARITY_STATUS,
  REDUCER_CONDENSATION_REQUEST_SCHEMA,
  REDUCER_PRODUCTION_BLOCKER_CODES,
  REDUCER_SAMPLING_RULE,
  REDUCER_SEGMENT_COUNT,
  ReducerCondensationError,
  assessReducerCondensationProductionReadiness,
  compileTenCylinderReducerAuthority,
  computeReducerCondensationRequestSemanticHash,
  requireReducerCondensationProductionReady,
  sealReducerCondensationRequest,
} from '../src/core/linear-fea-reducer-condensation/index.js';
import { requireReducerOwnerAuthorization } from '../src/core/linear-fea-reducer-condensation/production-readiness.js';
import {
  PRODUCTION_CAPABILITY_PROFILE,
  productionComponentLimitation,
} from '../src/core/linear-piping-analysis-consumer/production-capability-profile.js';
import { REDUCER_PRODUCTION_AUTHORIZATION } from '../src/core/linear-piping-analysis-consumer/reducer-production-authorization.js';

const CAESAR_PIPE_SHEAR_CORRECTION_FACTOR = 0.5;

function close(actual, expected, message, relativeTolerance = 1e-9, absoluteTolerance = 1e-8) {
  const tolerance = Math.max(absoluteTolerance, relativeTolerance * Math.max(1, Math.abs(expected)));
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} != ${expected} within ${tolerance}`);
}

function request(overrides = {}) {
  const draft = {
    schema: REDUCER_CONDENSATION_REQUEST_SCHEMA,
    reducerId: 'REDUCER-CONDENSATION-01',
    length: 1.5,
    fromSection: { outerDiameter: 0.32385, wallThickness: 0.0127 },
    toSection: { outerDiameter: 0.2191, wallThickness: 0.00818 },
    segmentCount: 10,
    samplingRule: REDUCER_SAMPLING_RULE,
    material: {
      elasticModulus: 200e9,
      shearModulus: 77e9,
      massDensity: 7850,
      thermalExpansionCoefficient: 12e-6,
    },
    gravity: {
      enabled: true,
      acceleration: 9.80665,
      directionLocal: [0, -1, 0],
      fluidDensity: 850,
      insulationThickness: 0.05,
      insulationDensity: 120,
    },
    thermal: { installationTemperature: 20, operatingTemperature: 220 },
    sourceEvidence: {
      sourceId: 'HEXAGON-REDUCER-TEN-CYLINDER',
      sourceRevision: 'VERSION-12-14',
      sourceSemanticHash: semanticHash({ rule: 'ten-cylinders', status: 'public-doc' }),
    },
    semanticHash: '',
    ...overrides,
  };
  draft.semanticHash = computeReducerCondensationRequestSemanticHash(draft);
  return draft;
}

function annulus(outer, wall) {
  const inner = outer - 2 * wall;
  const area = Math.PI * (outer ** 2 - inner ** 2) / 4;
  const I = Math.PI * (outer ** 4 - inner ** 4) / 64;
  return { area, I, J: 2 * I };
}

console.log('\n--- LFEA B-3.23 ten-cylinder reducer condensation ---');

const accepted = sealReducerCondensationRequest({ ...request(), semanticHash: '' });
const authority = compileTenCylinderReducerAuthority(accepted);
assert.equal(authority.schema, 'fea-linear-reducer-condensation-authority/v1');
assert.equal(authority.parityStatus, REDUCER_CANDIDATE_PARITY_STATUS);
assert.equal(authority.segments.length, 10);
assert.equal(authority.structuralParticipation.condensedInternalStationCount, 9);
assert.equal(authority.structuralParticipation.cylinderBeamFormulation, 'PIPE_FRAME3D_TIMOSHENKO_V1');
assert.equal(authority.structuralParticipation.shearCorrectionFactorY, CAESAR_PIPE_SHEAR_CORRECTION_FACTOR);
assert.equal(authority.structuralParticipation.shearCorrectionFactorZ, CAESAR_PIPE_SHEAR_CORRECTION_FACTOR);
assert.equal(authority.condensed.localStiffness.length, 144);
assert.equal(authority.condensed.gravityLocalVector.length, 12);
assert.equal(authority.condensed.thermalInitialStrainLocalVector.length, 12);
assert.equal(Object.isFrozen(authority), true);
for (const segment of authority.segments) {
  assert.ok(segment.shearFlexibility.phiXY > 0);
  assert.ok(segment.shearFlexibility.phiXZ > 0);
  assert.equal(segment.shearFlexibility.correctionFactorY, CAESAR_PIPE_SHEAR_CORRECTION_FACTOR);
  assert.equal(segment.shearFlexibility.correctionFactorZ, CAESAR_PIPE_SHEAR_CORRECTION_FACTOR);
}

// Production-readiness is deliberately stricter than mathematical self-consistency.
// Ten cylinders are documented; the exact section sampling station is not. The
// current midpoint rule must therefore remain unusable as an "exact CAESAR"
// production authority until controlled source/parity evidence changes this boundary.
const readiness = assessReducerCondensationProductionReadiness(authority);
assert.equal(readiness.status, 'BLOCK');
assert.equal(readiness.productionUseAuthorized, false);
assert.equal(readiness.samplingRule, REDUCER_SAMPLING_RULE);
assert.equal(readiness.parityStatus, REDUCER_CANDIDATE_PARITY_STATUS);
for (const code of REDUCER_PRODUCTION_BLOCKER_CODES) {
  assert.ok(readiness.blockerCodes.includes(code), `Missing reducer production blocker ${code}.`);
}
assert.throws(
  () => requireReducerCondensationProductionReady(authority),
  (error) => error?.name === 'ReducerProductionReadinessError'
    && error?.code === 'REDUCER_PRODUCTION_PARITY_NOT_QUALIFIED'
    && error?.readiness?.productionUseAuthorized === false,
  'Candidate reducer authority must fail closed at the production boundary.',
);
assertCandidateReducerReachedOnlyUnderOwnerAuthorization(readiness);

let axialCompliance = 0;
let torsionalCompliance = 0;
for (const segment of authority.segments) {
  axialCompliance += segment.length / (accepted.material.elasticModulus * segment.section.area);
  torsionalCompliance += segment.length / (accepted.material.shearModulus * segment.section.polarMoment);
}
close(authority.condensed.localStiffness[0], 1 / axialCompliance, 'series axial stiffness', 2e-9, 1e-4);
close(authority.condensed.localStiffness[3 * 12 + 3], 1 / torsionalCompliance, 'series torsional stiffness', 2e-9, 1e-4);

const gravity = authority.condensed.gravityLocalVector;
close(gravity[1] + gravity[7], -authority.gravity.totalWeight, 'gravity resultant', 2e-9, 1e-6);
const boundaryFirstMoment = gravity[5] + gravity[11] + accepted.length * gravity[7];
close(boundaryFirstMoment, -authority.gravity.firstMomentFromEnd, 'gravity first moment', 2e-8, 1e-5);
close(authority.gravity.centroidFromEnd, authority.gravity.firstMomentFromEnd / authority.gravity.totalWeight, 'reported center of gravity');

const thermal = authority.condensed.thermalInitialStrainLocalVector;
close(thermal[0] + thermal[6], 0, 'thermal axial resultant', 1e-9, 1e-5);
assert.ok(thermal[0] < 0 && thermal[6] > 0);

const uniformRequest = sealReducerCondensationRequest({
  ...request({
    reducerId: 'REDUCER-CONDENSATION-UNIFORM',
    toSection: { outerDiameter: 0.32385, wallThickness: 0.0127 },
    gravity: { ...request().gravity, enabled: false },
    thermal: { installationTemperature: 20, operatingTemperature: 20 },
  }),
  semanticHash: '',
});
const uniform = compileTenCylinderReducerAuthority(uniformRequest);
const properties = annulus(0.32385, 0.0127);
const direct = frameLocalStiffness({
  elasticModulus: 200e9,
  shearModulus: 77e9,
  area: properties.area,
  secondMomentY: properties.I,
  secondMomentZ: properties.I,
  polarMoment: properties.J,
  length: 1.5,
  shearDeformation: true,
  shearCorrectionFactorY: CAESAR_PIPE_SHEAR_CORRECTION_FACTOR,
  shearCorrectionFactorZ: CAESAR_PIPE_SHEAR_CORRECTION_FACTOR,
}).matrix;
for (let index = 0; index < 144; index += 1) {
  close(uniform.condensed.localStiffness[index], direct[index], `uniform condensed stiffness[${index}]`, 2e-8, 1e-3);
}
assert.deepEqual(uniform.condensed.gravityLocalVector, new Array(12).fill(0));

assert.deepEqual(compileTenCylinderReducerAuthority(accepted), authority);
assert.throws(
  () => compileTenCylinderReducerAuthority({ ...accepted, length: 2 }),
  (error) => error instanceof ReducerCondensationError && error.code === 'REDUCER_CONDENSATION_HASH_MISMATCH',
);
assert.throws(
  () => sealReducerCondensationRequest({ ...request({ samplingRule: 'UNVERIFIED-ENDPOINT' }), semanticHash: '' }),
  (error) => error instanceof ReducerCondensationError && error.code === 'REDUCER_CONDENSATION_SAMPLING_RULE_INVALID',
);

console.log(JSON.stringify({
  check: 'lfea-b3.23-reducer-condensation',
  status: 'PASS',
  authorityHash: authority.semanticHash,
  totalWeight: authority.gravity.totalWeight,
  centroidFromEnd: authority.gravity.centroidFromEnd,
  cylinderBeamFormulation: authority.structuralParticipation.cylinderBeamFormulation,
  parityStatus: authority.parityStatus,
  productionReadiness: readiness.status,
  productionUseAuthorized: readiness.productionUseAuthorized,
  productionBlockerCodes: readiness.blockerCodes,
}, null, 2));
console.log('LFEA B-3.23 ten-cylinder reducer condensation PASS');

/**
 * Production has used the ten-cylinder reducer since 2026-08-27 under the
 * owner's authorization (reducer-production-authorization.js), on by default
 * since 2026-12-03 (PR #26). That is not S4 qualification -- the readiness
 * above stays BLOCK -- so production may reach the candidate authority only
 * through the reducer augmentation, only behind that authorization (which must
 * name every blocker it leaves open), and only under the disclosed limitation
 * UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT. Before 2026-12-06 this
 * guard required that production never reach it, which predates the owner's
 * authorization and failed outside CI.
 */
function assertCandidateReducerReachedOnlyUnderOwnerAuthorization(currentReadiness) {
  if (currentReadiness.productionUseAuthorized) return;
  const root = new URL('../src/core/linear-piping-analysis-consumer/', import.meta.url);
  const read = (name) => fs.readFileSync(new URL(name, root), 'utf8');
  const files = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => entry.name);
  const compiling = files.filter((name) => read(name).includes('compileTenCylinderReducerAuthority')).sort();
  assert.deepEqual(compiling, ['reducer-condensation-augmentation.js'],
    'Only the reducer augmentation may compile the candidate reducer authority in production.');
  const augmenting = files.filter((name) => name !== 'reducer-condensation-augmentation.js'
    && /\baugmentFrameElementReducer\(/u.test(read(name))).sort();
  assert.deepEqual(augmenting, ['inputxml-linear-element-authorities.js'],
    'Only the element authorities may apply the reducer augmentation.');
  const site = read('inputxml-linear-element-authorities.js');
  const gate = site.indexOf('requireReducerOwnerAuthorization(REDUCER_PRODUCTION_AUTHORIZATION)');
  const use = site.indexOf('augmentFrameElementReducer({');
  assert.ok(gate >= 0 && use > gate, 'The reducer augmentation runs only after the owner authorization is checked.');
  assert.match(site, /capability\.reducerExactMechanics === true/u, 'The augmentation follows the capability profile.');
  assert.equal(requireReducerOwnerAuthorization(REDUCER_PRODUCTION_AUTHORIZATION), REDUCER_PRODUCTION_AUTHORIZATION);
  for (const code of REDUCER_PRODUCTION_BLOCKER_CODES) {
    assert.ok(REDUCER_PRODUCTION_AUTHORIZATION.blockersExplicitlyNotClosed.includes(code),
      `The owner authorization names ${code} as not closed.`);
  }
  assert.throws(
    () => requireReducerOwnerAuthorization({ ...REDUCER_PRODUCTION_AUTHORIZATION, blockersExplicitlyNotClosed: [] }),
    (error) => error?.code === 'REDUCER_OWNER_AUTHORIZATION_INCOMPLETE',
    'An authorization that leaves a blocker unnamed is refused.',
  );
  assert.equal(PRODUCTION_CAPABILITY_PROFILE.reducerExactMechanics, true, 'Ten-cylinder reducers are on by default.');
  assert.equal(productionComponentLimitation('REDUCER'), 'UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT',
    'A production reducer carries the unqualified-sampling limitation, never a clean exact label.');
  assert.equal(
    productionComponentLimitation('REDUCER', { ...PRODUCTION_CAPABILITY_PROFILE, reducerExactMechanics: false }),
    'GENERIC_APPROX_REDUCER_UNIFORM_SECTION',
  );
}
