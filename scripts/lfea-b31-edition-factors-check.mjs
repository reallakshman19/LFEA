#!/usr/bin/env node
/**
 * The chosen B31.3 edition, applied to every fitting factor (step 1 of
 * docs/NEXT-3-STEPS-2026-12-10.md; src/lfea/practical-b31-edition-factors.js).
 *
 * EDN-01  BM1 bends, chosen on the Source tab's edition control: under
 *         B31.3-2022 + B31J 2017 the sustained index is I = i; under
 *         B31.3-2018 Appendix D it is max(0.75 i, 1) at every bend end, the
 *         1.99 / 1.66 CAESAR printed for BM1's 2018 run. The expansion SIF
 *         comes from Appendix D (the same bend formula as B31J).
 * EDN-02  BM4 under 2018: welding-tee ends take Table D300 (i_i = 0.75 i_o +
 *         0.25, index max(0.75 i, 1)); reducer ends keep B31J's factors,
 *         labelled LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D; weldolet and
 *         two-leg tee ends do not change.
 * EDN-03  The default: the assumed basis and an explicit B31.3-2022 choice give
 *         the same sealed factor sets; B31.3-2020 (B31J 2017 too) the same
 *         factors.
 * EDN-04  A model with no bend and no three-leg tee carries no edition
 *         authority: the label says the edition changes no factor.
 * EDN-05  Labels: the code-check status line and the Source tab's basis name
 *         the edition and its sustained rule.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLfeaNativeB31PublicationAuthority } from '../src/lfea/native-b31-publication-authority.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaNativeResultsAuthority } from '../src/lfea/native-results-authority.js';
import { runLfeaPracticalB31Check } from '../src/lfea/practical-b31-check.js';
import { LFEA_PRACTICAL_FITTING_PROFILE, lfeaB31EndFittings } from '../src/lfea/practical-b31-fittings.js';
import {
  LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D, LFEA_PRACTICAL_DEFAULT_EDITION, lfeaPracticalFittingEdition,
} from '../src/lfea/practical-b31-edition-factors.js';
import {
  lfeaComponentFactorBasis, setLfeaBendFactorAuthoritySelection,
} from '../src/workspace/lfea-bend-factor-authority-control.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight, prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

const BM1 = 'benchmarks/LFEA/BM1/BM1_InputXML.xml';
const BM4 = 'benchmarks/LFEA/BM4/InputXML_BM4.repaired.xml';
const CASES = ['IXP-W', 'IXP-WP'];
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)),
  `${label}: ${actual} vs ${expected}`);
const legacyIndex = (sif) => Math.max(0.75 * sif, 1);

/** A pre-flight on the edition the Source tab's control holds (null: the assumed default). */
function preFlightOn(path, editionProfileId) {
  setLfeaBendFactorAuthoritySelection(editionProfileId === null ? null
    : { editionProfileId, smooth90FlexibilityCorrection: false });
  try {
    return prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
      { fileName: path, content: readFileSync(path, 'utf8') }, { requestedCaseIds: CASES }));
  } finally {
    setLfeaBendFactorAuthoritySelection(null);
  }
}

const values = (indices) => Object.fromEntries(Object.entries(indices).map(([key, entry]) => [key, entry.value]));

// EDN-01 ---------------------------------------------------------------------
const bm1B31j = lfeaB31EndFittings(preFlightOn(BM1, 'B31_3_2022_B31J_2017'));
const bm1Pf2018 = preFlightOn(BM1, 'B31_3_2018_APPENDIX_D');
const bm12018 = lfeaB31EndFittings(bm1Pf2018);
assert.equal(bm12018.edition.editionProfileId, 'B31_3_2018_APPENDIX_D', 'the edition comes from the sealed bend-factor authority');
assert.equal(bm1Pf2018.preparation.stiffnessPreflight.bendFactorAuthority.editionProfileId, 'B31_3_2018_APPENDIX_D',
  'the bend flexibility uses the same authority');
const bm1Bends = [...bm12018.fittings].filter(([, row]) => row.kind === 'BEND');
assert.equal(bm1Bends.length, 24, 'BM1: 24 bend ends');
for (const [key, row] of bm1Bends) {
  const set = row.stressFactorSet;
  const before = bm1B31j.fittings.get(key).stressFactorSet;
  assert.equal(before.sourceIdentity.standard, 'ASME_B31J_2017', `${key}: B31J under 2022`);
  assert.equal(set.sourceIdentity.standard, 'ASME_B31_3_2018_APPENDIX_D', `${key}: Appendix D under 2018`);
  for (const plane of ['inPlaneBending', 'outOfPlaneBending']) {
    close(before.sustainedIndices[plane].value, before.displacementSifs[plane].value, `${key} ${plane}: I = i under B31J`);
    // Appendix D's bend SIF is B31J's formula (0.9 / h^(2/3), 0.75 / h^(2/3), pressure-corrected).
    close(set.displacementSifs[plane].value, before.displacementSifs[plane].value, `${key} ${plane}: Appendix D SIF`);
    close(set.sustainedIndices[plane].value, legacyIndex(set.displacementSifs[plane].value), `${key} ${plane}: max(0.75 i, 1)`);
  }
  assert.deepEqual([set.sustainedIndices.axial.value, set.sustainedIndices.torsional.value], [1, 1], `${key}: Ia = It = 1 (para 320.2)`);
}
// The 90° bends at 45-50: CAESAR's 2018 output prints these indices (BM1_CIIOutput.xml).
const at4550 = values(bm12018.fittings.get('IXP.E5.BEND.E1:I').stressFactorSet.sustainedIndices);
assert.deepEqual([at4550.inPlaneBending, at4550.outOfPlaneBending].map((value) => value.toFixed(2)), ['1.99', '1.66'],
  "BM1 45-50: CAESAR's 2018 sustained indices");
console.log(`LFEA-EDN-01 PASS BM1: ${bm1Bends.length} bend ends, I = i under B31J, max(0.75 i, 1) under 2018 (45-50: ${at4550.inPlaneBending.toFixed(3)} / ${at4550.outOfPlaneBending.toFixed(3)})`);

// EDN-02 ---------------------------------------------------------------------
const bm4Default = lfeaB31EndFittings(preFlightOn(BM4, null));
const bm42018 = lfeaB31EndFittings(preFlightOn(BM4, 'B31_3_2018_APPENDIX_D'));
const kinds = (found) => [...found.fittings.values()].reduce((sum, row) => ({ ...sum, [row.kind]: (sum[row.kind] ?? 0) + 1 }), {});
assert.deepEqual(kinds(bm42018), kinds(bm4Default), 'the same fitting ends under either edition');
assert.equal(bm42018.unsupported.size, bm4Default.unsupported.size);
let teeEnds = 0;
let reducerEnds = 0;
let unchangedEnds = 0;
for (const [key, row] of bm42018.fittings) {
  const before = bm4Default.fittings.get(key);
  const set = row.stressFactorSet;
  if (row.kind === 'WELDING_TEE') {
    teeEnds += 1;
    assert.equal(set.sourceIdentity.standard, 'ASME_B31_3_2018_APPENDIX_D', `${key}: Table D300 tee`);
    const sif = values(set.displacementSifs);
    // The tee-plane mapping is the same; Table D300: i_i = 0.75 i_o + 0.25.
    close(sif.inPlaneBending, Math.max(0.75 * sif.outOfPlaneBending + 0.25, 1), `${key}: i_i = 0.75 i_o + 0.25`);
    for (const plane of ['inPlaneBending', 'outOfPlaneBending']) {
      close(set.sustainedIndices[plane].value, legacyIndex(sif[plane]), `${key} ${plane}: max(0.75 i, 1)`);
    }
  } else if (row.kind === 'REDUCER') {
    reducerEnds += 1;
    assert.equal(set.sourceIdentity.standard, 'ASME_B31J_2017', `${key}: the reducer keeps B31J`);
    assert.deepEqual([values(set.displacementSifs), values(set.sustainedIndices)],
      [values(before.stressFactorSet.displacementSifs), values(before.stressFactorSet.sustainedIndices)], `${key}: B31J reducer factors`);
    assert.match(row.note, new RegExp(LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D.sourceId, 'u'), `${key}: labelled`);
    assert.doesNotMatch(before.note, /LFEA_DEFAULT_REDUCER_B31J_UNDER_APPENDIX_D/u, `${key}: no label under B31J`);
  } else if (row.kind === 'WELDOLET' || row.kind === 'TWO_LEG_TEE') {
    unchangedEnds += 1;
    assert.equal(set.semanticHash, before.stressFactorSet.semanticHash, `${key}: ${row.kind} does not depend on the edition`);
  }
}
assert.deepEqual([teeEnds, reducerEnds, unchangedEnds], [6, 8, 8 + 1], 'BM4: 6 tee, 8 reducer, 8 weldolet and 1 two-leg tee ends');
console.log(`LFEA-EDN-02 PASS BM4 under 2018: ${teeEnds} tee ends on Table D300, ${reducerEnds} reducer ends on B31J (labelled), ${unchangedEnds} weldolet / two-leg tee ends unchanged`);

// EDN-03 ---------------------------------------------------------------------
assert.equal(LFEA_PRACTICAL_FITTING_PROFILE, LFEA_PRACTICAL_DEFAULT_EDITION);
assert.equal(bm4Default.edition.editionProfileId, 'B31_3_2022_B31J_2017', 'the assumed default is B31.3-2022 + B31J 2017');
const hashes = (found) => [...found.fittings].map(([key, row]) => [key, row.stressFactorSet.semanticHash]);
assert.deepEqual(hashes(lfeaB31EndFittings(preFlightOn(BM4, 'B31_3_2022_B31J_2017'))), hashes(bm4Default),
  'an explicit B31.3-2022 choice gives the default factor sets');
const bm42020 = lfeaB31EndFittings(preFlightOn(BM4, 'B31_3_2020_B31J_2017'));
for (const [key, row] of bm42020.fittings) {
  const before = bm4Default.fittings.get(key).stressFactorSet;
  assert.deepEqual([values(row.stressFactorSet.displacementSifs), values(row.stressFactorSet.sustainedIndices)],
    [values(before.displacementSifs), values(before.sustainedIndices)], `${key}: B31.3-2020 uses B31J 2017 too`);
}
console.log(`LFEA-EDN-03 PASS the default and an explicit 2022 choice give the same ${bm4Default.fittings.size} sealed factor sets; 2020 the same factors`);

// EDN-04 ---------------------------------------------------------------------
const none = lfeaPracticalFittingEdition({ preparation: { stiffnessPreflight: { bendFactorAuthority: null, branchFactorAuthority: null } } });
assert.equal(none.governs, false);
assert.equal(none.editionProfileId, LFEA_PRACTICAL_DEFAULT_EDITION);
assert.match(none.label, /no bend or three-leg welding tee in the model, so the edition changes no factor/u);
assert.equal(bm42018.edition.governs, true);
console.log('LFEA-EDN-04 PASS a model with neither authority: the label says the edition changes no factor');

// EDN-05 ---------------------------------------------------------------------
function statusOf(preFlight) {
  const accepted = preFlight.solveAuthorized ? preFlight : authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Edition check.' });
  const executionAuthority = createLfeaNativeExecutionAuthority();
  const state = executionAuthority.run(accepted);
  const resultsState = createLfeaNativeResultsAuthority().recover(accepted, state);
  const b31 = createLfeaNativeB31PublicationAuthority();
  const status = runLfeaPracticalB31Check({
    sourceController: { getPreFlight: () => accepted },
    executionAuthority,
    stageNativeB31Authority: (input) => b31.stage(accepted, input),
    authorizeNativeB31Authority: (approval) => b31.authorize(accepted, approval),
    publishNativeB31Application: () => b31.publish(accepted, state, resultsState),
  }, { scMpa: 137.9, shMpa: 130 });
  return { status, reason: b31.getState().authorization.reason };
}
const bm1Status2018 = statusOf(bm1Pf2018);
assert.match(bm1Status2018.status, /Factor basis: B31\.3-2018 Appendix D, sustained index max\(0\.75 i, 1\) \(para 320\.2\)\./u);
assert.match(bm1Status2018.status, /Appendix D bend SIFs at 24 bend end\(s\), pressure-corrected/u);
assert.match(bm1Status2018.reason, /factor basis B31\.3-2018 Appendix D, sustained index max\(0\.75 i, 1\) \(para 320\.2\)/u);
const bm1StatusDefault = statusOf(preFlightOn(BM1, null)).status;
assert.match(bm1StatusDefault, /Factor basis: B31\.3-2022 \+ B31J 2017, sustained indices from B31J 2017 Table 1-1, I = i at bends and reducers\./u);
assert.match(bm1StatusDefault, /B31J bend SIFs at 24 bend end\(s\), pressure-corrected/u);
setLfeaBendFactorAuthoritySelection({ editionProfileId: 'B31_3_2018_APPENDIX_D', smooth90FlexibilityCorrection: false });
const basis = lfeaComponentFactorBasis().label;
setLfeaBendFactorAuthoritySelection(null);
assert.equal(basis, 'ASME B31.3 2018 — Appendix D; smooth 90° correction not applied; sustained index max(0.75 i, 1) (para 320.2)');
assert.match(lfeaComponentFactorBasis().label, /sustained indices from B31J 2017 Table 1-1/u, 'the assumed default names B31J');
console.log('LFEA-EDN-05 PASS the status line, the sealed reason and the Source tab basis name the edition and its sustained rule');
console.log('LFEA B31 edition factors check PASS');
