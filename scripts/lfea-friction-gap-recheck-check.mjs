#!/usr/bin/env node
/**
 * Friction on operating cases (step 2 of docs/NEXT-5-STEPS-2026-12-06.md): the
 * friction iteration (src/lfea/support-friction.js) rechecks gaps once friction
 * is within LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE, 10%, of the largest
 * capacity. Until 2026-12-06 it waited for 1%: on the large export's W+T2+P1
 * case a support beside open gaps crept and the residual stayed near 13%, so
 * the case stopped at the 60-solve cap with the pipe past three gaps CAESAR
 * closes (docs/PRACTICAL_ANALYSIS_POLICY.md, "Friction on operating cases").
 *
 * FGAP-01  A stand-in structure with the same trouble: one support sliding
 *          toward a 1.5 mm gap, its normal force growing as it slides, so the
 *          iteration approaches slowly. Rechecked at 10% the gap closes at the
 *          first solve within 10% (above 1%) and the case settles with the pipe
 *          held at the gap. Rechecked only at 1%, it stops at the cap with the
 *          pipe past the gap.
 * FGAP-02  A real run seals the tolerance in the active-set record (BM1 with
 *          friction, Bourdon NONE), and its friction cases settle.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE,
  LFEA_SUPPORT_FRICTION_SOLVE_CAP,
  LFEA_SUPPORT_FRICTION_STATUS,
  iterateLfeaSupportFriction,
} from '../src/lfea/support-friction.js';
import { law } from '../src/lfea/support-friction-secant.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';

// FGAP-01 --------------------------------------------------------------------
assert.equal(LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE, 0.1, 'gaps are rechecked once friction is within 10%');
const MU = 0.3;
const NORMAL_N = 1000;
const FREE_M = 0.010; // where the pipe would go with no friction
const COMPLIANCE_M_PER_N = 2e-5; // how far it gives per newton held back
const NORMAL_GROWTH_M = 0.0045; // the normal force grows by NORMAL_N per this slide
const GAP_M = 0.0015;
const OLD_TOLERANCE = 0.01;

function standIn(tolerance) {
  let lastResidual = Number.POSITIVE_INFINITY;
  let lastSlide = 0;
  let firstCheck = null;
  const open = new Map([['GAP', 'OPEN']]);
  const closed = new Map([['GAP', 'CLOSED+']]);
  const result = iterateLfeaSupportFriction({
    friction: { restraints: [{ constraintId: 'Y', nodeId: 'N', sourceNodeId: 'N', dof: 'UY', mu: MU, oneWaySide: null, gapped: false }], notApplied: [] },
    constraints: [
      { constraintId: 'Y', nodeId: 'N', dof: 'UY', behavior: 'FIXED' },
      { constraintId: 'GAP', nodeId: 'N', dof: 'UX', behavior: 'FIXED' },
    ],
    contact: {
      initial: open,
      start: open,
      key: (state) => state.get('GAP'),
      inputs: (state) => (state.get('GAP') === 'OPEN'
        ? { releasedConstraintIds: ['GAP'], constraintOffsets: [] }
        : { releasedConstraintIds: [], constraintOffsets: [{ constraintId: 'GAP', value: GAP_M }] }),
      // The iteration asks only within LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE;
      // `tolerance` narrows that to stand for the earlier rule.
      next: (state, execution) => {
        firstCheck ??= lastResidual;
        if (lastResidual > tolerance) return null;
        const slide = execution.displacement.find((row) => row.dof === 'UX').value;
        return state.get('GAP') === 'OPEN' && slide > GAP_M ? closed : null;
      },
    },
    solveCase: (inputs) => {
      const isOpen = inputs.releasedConstraintIds.includes('GAP');
      const stiffness = inputs.supportSprings.find((row) => row.direction[0] === 1)?.stiffness ?? 0;
      const slide = isOpen ? FREE_M / (1 + stiffness * COMPLIANCE_M_PER_N) : GAP_M;
      const normal = NORMAL_N * (1 + slide / NORMAL_GROWTH_M);
      const friction = isOpen ? -stiffness * slide : 0;
      lastResidual = isOpen ? Math.abs(friction - law([slide, 0], MU * normal)[0]) / (MU * normal) : 0;
      lastSlide = slide;
      return {
        execution: {
          reactions: [
            { nodeId: 'N', dof: 'UY', value: normal },
            { nodeId: 'N', dof: 'UX', value: isOpen ? friction : -(FREE_M - GAP_M) / COMPLIANCE_M_PER_N },
            { nodeId: 'N', dof: 'UZ', value: 0 },
          ],
          displacement: [{ nodeId: 'N', dof: 'UX', value: slide }, { nodeId: 'N', dof: 'UZ', value: 0 }],
        },
      };
    },
  });
  return { result, lastSlide, firstCheck };
}

const now = standIn(LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE);
assert.equal(now.result.status, LFEA_SUPPORT_FRICTION_STATUS.CONVERGED, 'rechecked at 10%, the case settles');
assert.equal(now.result.contactChanges.length, 1, 'the gap closes once');
assert.equal(now.result.contactState.get('GAP'), 'CLOSED+');
assert.equal(now.lastSlide, GAP_M, 'the pipe is held at the gap');
assert.ok(now.firstCheck > OLD_TOLERANCE && now.firstCheck <= LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE,
  `the gap is checked at the first solve within 10%, before 1% (${now.firstCheck})`);
const before = standIn(OLD_TOLERANCE);
assert.equal(before.result.status, LFEA_SUPPORT_FRICTION_STATUS.NOT_CONVERGED_SOLVE_CAP, 'rechecked only at 1%, the case stops at the cap');
assert.equal(before.result.solveCount, LFEA_SUPPORT_FRICTION_SOLVE_CAP);
assert.ok(before.lastSlide > GAP_M, `and the pipe ends past the gap (${before.lastSlide})`);
console.log(`LFEA-FGAP-01 PASS rechecked at 10% the gap closes and the case settles in ${now.result.solveCount} solves; at 1% it stops at the cap ${(before.lastSlide * 1000).toFixed(3)} mm into a 1.5 mm gap`);

// FGAP-02 --------------------------------------------------------------------
const file = 'benchmarks/LFEA/BM1/BM1_InputXML.xml';
const requestedCaseIds = ['IXP-WP', 'IXP-WPT'];
let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName: file, content: readFileSync(file, 'utf8') }, { requestedCaseIds }), { bourdonMode: 'NONE' });
assert.notEqual(preFlight.status, 'BLOCK');
if (!preFlight.solveAuthorized) {
  preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Friction gap recheck check.' });
}
const state = createLfeaNativeExecutionAuthority().run(preFlight, { requestedCaseIds });
assert.equal(state.currentness, 'CURRENT');
const record = state.execution.unilateralActiveSet;
assert.equal(record.supportFriction.contactTolerance, LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE, 'the record seals the tolerance');
for (const row of record.cases) assert.equal(row.friction.status, LFEA_SUPPORT_FRICTION_STATUS.CONVERGED, `${row.caseId} settles`);
console.log('LFEA-FGAP-02 PASS the active-set record seals the 10% recheck, and BM1\'s friction cases settle');

console.log(JSON.stringify({ check: 'lfea-friction-gap-recheck', status: 'PASS', settledIn: now.result.solveCount }));
