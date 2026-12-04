#!/usr/bin/env node

/**
 * The per-model Bourdon setting (src/workspace/lfea-bourdon-setting.js), on
 * BM4_L (ACCDB), solved end to end with each of CAESAR's three settings:
 *
 *   - No setting (the labelled default) and TRANSLATION_AND_ROTATION give
 *     identical execution hashes: the default changes no result.
 *   - NONE removes every pressure load: IXP-WP equals IXP-W in displacement
 *     and reaction to 1e-9 of the largest value.
 *   - TRANSLATION differs from both (elongation on, bend opening off).
 *   - The run identity differs between settings, and the default carries the
 *     ADVISORY finding LFEA_BOURDON_SETTING_DEFAULT; a chosen setting does not.
 *   - A stiffness pre-flight whose profile no setting gives is refused.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createLinearPipingAccdbSession,
  prepareLinearPipingAccdbPreFlight,
} from '../src/workspace/linear-piping-accdb-intake.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { sealInputXmlProductionBendFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-bend-factor-authority.js';
import { sealInputXmlProductionBranchFactorAuthority } from '../src/core/linear-piping-analysis-consumer/inputxml-production-branch-factor-authority.js';
import {
  PRODUCTION_CAPABILITY_PROFILE,
  productionCapabilityProfileFor,
  productionCapabilityProfileForHash,
  sealedProductionCapabilityProfile,
} from '../src/core/linear-piping-analysis-consumer/production-capability-profile.js';
import { semanticHash } from '../src/core/shared-piping-model/canonical-json.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import {
  LFEA_BOURDON_SETTING_DEFAULT,
  lfeaBourdonSetting,
  setLfeaBourdonSelection,
  lfeaBourdonSelection,
} from '../src/workspace/lfea-bourdon-setting.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ACCDB = path.join(ROOT, 'benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB');
const CASE_IDS = ['IXP-W', 'IXP-WP'];
const MODEL_TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT',
  'INPUT_NODAL_COORDINATES', 'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS',
  'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS',
];

// The profiles: TRANSLATION_AND_ROTATION is today's profile itself.
assert.equal(productionCapabilityProfileFor('TRANSLATION_AND_ROTATION'), PRODUCTION_CAPABILITY_PROFILE);
assert.equal(productionCapabilityProfileFor('NONE').pressureAxialThrust, false);
assert.equal(productionCapabilityProfileFor('NONE').pressureBourdon, false);
assert.equal(productionCapabilityProfileFor('TRANSLATION').pressureAxialThrust, true);
assert.equal(productionCapabilityProfileFor('TRANSLATION').pressureBourdon, false);
for (const mode of ['NONE', 'TRANSLATION', 'TRANSLATION_AND_ROTATION']) {
  const profile = productionCapabilityProfileFor(mode);
  assert.equal(profile.pressureCodeStress, true, `${mode}: the B31 pressure stress is a code stress, never switched off.`);
  assert.equal(productionCapabilityProfileForHash(semanticHash(profile)), profile);
}
assert.throws(() => productionCapabilityProfileFor('ON'), /Unknown Bourdon setting/u);
assert.throws(() => sealedProductionCapabilityProfile({ productionCapabilityProfileHash: semanticHash({ stale: true }) }),
  (error) => error.code === 'PRODUCTION_CAPABILITY_PROFILE_STALE');

// The setting and its label; the choice is kept per model.
assert.equal(lfeaBourdonSetting(null).mode, 'TRANSLATION_AND_ROTATION');
assert.equal(lfeaBourdonSetting(null).assumed, true);
assert.match(lfeaBourdonSetting(null).label, /LFEA_BOURDON_SETTING_DEFAULT.*CAESAR's own default is NONE.*NOT ENGINEER-REVIEWED/u);
assert.equal(lfeaBourdonSetting('NONE').assumed, false);
setLfeaBourdonSelection('model-a', 'NONE');
assert.equal(lfeaBourdonSelection('model-a'), 'NONE');
assert.equal(lfeaBourdonSelection('model-b'), null, 'A choice for one model does not move another.');
setLfeaBourdonSelection('model-a', null);
assert.equal(lfeaBourdonSelection('model-a'), null);
assert.throws(() => setLfeaBourdonSelection('model-a', 'ON'), /Unknown Bourdon setting/u);

if (!fs.existsSync(ACCDB)) {
  console.log(JSON.stringify({ check: 'lfea-bourdon-setting', status: 'SKIPPED_MODEL_NOT_PRESENT' }));
  process.exit(0);
}

const MDBReaderModule = await import('mdb-reader');
const MDBReader = MDBReaderModule.default ?? MDBReaderModule;
const reader = new MDBReader(fs.readFileSync(ACCDB));
const tables = Object.fromEntries(MODEL_TABLES.map((name) => [name, { rows: reader.getTable(name).getData() }]));
const session = createLinearPipingAccdbSession(tables, { fileName: 'BM4_L.ACCDB', requestedCaseIds: CASE_IDS });
const factorAuthorities = {
  bendFactorAuthority: sealInputXmlProductionBendFactorAuthority({
    authorityId: 'BOURDON-CHECK-BEND', editionProfileId: 'B31_3_2022_B31J_2017',
    smooth90FlexibilityCorrection: true, sourceId: 'BOURDON_CHECK', sourceRevision: '1',
  }),
  branchFactorAuthority: sealInputXmlProductionBranchFactorAuthority({
    authorityId: 'BOURDON-CHECK-BRANCH', editionProfileId: 'B31_3_2022_B31J_2017',
    sourceId: 'BOURDON_CHECK', sourceRevision: '1',
  }),
};

function run(bourdonMode) {
  const prepared = prepareLinearPipingAccdbPreFlight(session.intake, session.sourceBundle, {
    ...factorAuthorities,
    ...(bourdonMode === undefined ? {} : { bourdonMode }),
  });
  assert.notEqual(prepared.status, 'BLOCK', `${bourdonMode ?? 'default'}: pre-flight must not block.`);
  const authorized = prepared.solveAuthorized ? prepared : authorizeLinearPipingInputXmlPreFlight(prepared, {
    approverIdentity: 'lfea-bourdon-setting-check',
    reason: 'Solve BM4_L with each Bourdon setting.',
  });
  const state = createLfeaNativeExecutionAuthority().run(authorized, { requestedCaseIds: CASE_IDS });
  assert.equal(state.currentness, 'CURRENT', `${bourdonMode ?? 'default'}: must solve: ${state.error ?? state.reason ?? ''}`);
  const cases = new Map(state.execution.caseExecutions.map((row) => [row.caseId, row]));
  return {
    preFlight: prepared,
    batchId: state.execution.executionBatchId,
    hashes: Object.fromEntries(CASE_IDS.map((caseId) => [caseId, cases.get(caseId).executionHash])),
    execution: (caseId) => cases.get(caseId).execution,
    defaultFindings: prepared.preparation.findings.filter((row) => row.code === LFEA_BOURDON_SETTING_DEFAULT),
  };
}

const started = Date.now();
const byDefault = run(undefined);
const both = run('TRANSLATION_AND_ROTATION');
const none = run('NONE');
const translation = run('TRANSLATION');

assert.deepEqual(both.hashes, byDefault.hashes, 'The default reproduces TRANSLATION_AND_ROTATION exactly.');
assert.equal(byDefault.defaultFindings.length, 1, 'The default is labelled by one finding.');
assert.equal(byDefault.defaultFindings[0].disposition, 'ADVISORY');
assert.match(byDefault.defaultFindings[0].message, /CAESAR's own default is NONE/u);
for (const chosen of [both, none, translation]) assert.equal(chosen.defaultFindings.length, 0, 'A chosen setting needs no default finding.');

const batches = [byDefault, none, translation].map((row) => row.batchId);
assert.equal(new Set(batches).size, 3, 'Each setting is its own run identity.');
assert.equal(new Set([none, translation, both].map((row) => row.hashes['IXP-WP'])).size, 3,
  'IXP-WP differs between the three settings.');

const local = (id) => String(id).slice(String(id).indexOf('.N') + 1);
const keyed = (rows) => new Map(rows.map((row) => [`${local(row.nodeId)} ${row.dof}`, row.value]));
function worstRelative(label, ours, theirs) {
  const a = keyed(ours); const b = keyed(theirs);
  assert.deepEqual([...b.keys()].sort(), [...a.keys()].sort(), `${label}: the same nodes and DOFs.`);
  const scale = Math.max(...[...a.values()].map(Math.abs));
  const worst = Math.max(...[...a.keys()].map((key) => Math.abs(a.get(key) - b.get(key))));
  assert.ok(scale > 0, `${label}: nonzero.`);
  return worst / scale;
}
const weight = none.execution('IXP-W');
const pressured = none.execution('IXP-WP');
const noneDisplacement = worstRelative('NONE displacements', weight.displacement, pressured.displacement);
const noneReaction = worstRelative('NONE reactions', weight.reactions, pressured.reactions);
assert.ok(noneDisplacement <= 1e-9, `NONE: IXP-WP displacements differ from IXP-W by ${noneDisplacement} of the largest.`);
assert.ok(noneReaction <= 1e-9, `NONE: IXP-WP reactions differ from IXP-W by ${noneReaction} of the largest.`);
// The weight case's hash carries the profile, so it differs; its values must not.
const weightAcross = worstRelative('IXP-W, NONE vs TRANSLATION_AND_ROTATION', weight.displacement, both.execution('IXP-W').displacement);
assert.ok(weightAcross <= 1e-12, `The weight case does not depend on the setting (${weightAcross}).`);
const pressureEffect = worstRelative('Today IXP-WP vs IXP-W', both.execution('IXP-W').displacement, both.execution('IXP-WP').displacement);
assert.ok(pressureEffect > 1e-3, `With TRANSLATION_AND_ROTATION pressure moves the pipe (${pressureEffect}).`);

console.log(JSON.stringify({
  check: 'lfea-bourdon-setting',
  status: 'PASS',
  defaultEqualsTranslationAndRotation: true,
  none: { displacementWorstRelative: noneDisplacement, reactionWorstRelative: noneReaction },
  weightCaseAcrossSettings: weightAcross,
  pressureEffectWithBoth: pressureEffect,
  seconds: Math.round((Date.now() - started) / 1000),
}, null, 2));
