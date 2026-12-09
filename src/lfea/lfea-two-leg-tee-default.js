/**
 * A CAESAR welding tee (SIF TYPE 3) at a node where only two pipes meet, the
 * branch not modelled: the SIFs CAESAR II prints there
 * (docs/PRACTICAL_ANALYSIS_POLICY.md). B31J's tee equations need a branch.
 * BM4_L 20700 (B31.3-2022 with B31J; OUTPUT_COMPONENT_STRESSES) shows what
 * CAESAR uses instead:
 *
 * - expansion (CASE 14): 1.5737 in and out of plane, torsion and axial 1, at
 *   both ends at the node. That is the B31.3-2018 Appendix D welding-tee
 *   out-of-plane SIF, 0.9 / h^(2/3) with h = 3.1 T / r (T the nominal wall,
 *   r the mean radius), to 1e-6. It is the larger of that tee's two SIFs and
 *   is used both ways: with no branch there is no tee plane.
 * - the bend ending at the node (CAESAR's TO node is on the arc) carries it at
 *   every arc point (20698, 20699, 20700), in each direction where it is
 *   larger than the bend's own SIF. The bend's straight lead stays at 1.
 * - sustained (CASE 6): no change. The bend keeps its own index and the
 *   straight pipe 1.
 *
 * One CAESAR point (scripts/lfea-bend-caesar-sif-check.mjs holds LFEA to it).
 * Labelled, never a stop.
 */
export const LFEA_TWO_LEG_TEE_DEFAULT = Object.freeze({
  standard: 'LFEA_CAESAR_BACKCALC',
  editionProfileId: 'B31_3_2018_APPENDIX_D',
  ruleId: 'TWO_LEG_WELDING_TEE_CAESAR_APPENDIX_D',
  sourceId: 'LFEA_DEFAULT_TWO_LEG_TEE_CAESAR',
  sourceRevision: '1',
  label: 'NOT ENGINEER-REVIEWED (LFEA default: CAESAR\'s expansion SIF at a welding tee with no branch modelled, '
    + 'the B31.3-2018 Appendix D welding-tee i_o in and out of plane; matched to CAESAR at BM4_L 20700 only)',
});

/** CAESAR's SIF at the two-leg welding tee, BM4_L CASE 14 (EXP); millimetres as CAESAR stores them. */
export const LFEA_CAESAR_TWO_LEG_TEE_POINT = Object.freeze({
  outerDiameter: 168.27499389648438,
  wallThickness: 10.972800254821777,
  sif: 1.5737156867980957,
  source: 'BM4_L 20700',
});
