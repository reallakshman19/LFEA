import {
  LFEA_UNILATERAL_ACTIVE_SET_REVIEWER,
  LFEA_UNILATERAL_ACTIVE_SET_SOURCE,
  LFEA_UNILATERAL_ACTIVE_SET_STATUS,
} from './unilateral-active-set-contract.js';

const OPEN = 'OPEN';

/** One line for the Results basis, or null when no record exists. */
export function lfeaUnilateralActiveSetLabel(record) {
  if (!record) return null;
  // Support friction has its own line (support-friction-label.js) once the record carries it.
  const friction = !record.supportFriction && record.frictionNotAppliedCount
    ? ` ${record.frictionNotAppliedCount} support friction coefficient(s) not applied: those supports slide freely.`
    : '';
  if (record.status === LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_APPLICABLE) {
    return `No rigid one-way or gapped supports in the model (${LFEA_UNILATERAL_ACTIVE_SET_SOURCE}).${friction}`;
  }
  const gapText = (row) => {
    const all = row.gaps ?? [];
    if (all.length === 0) return '';
    const closed = all.filter((gap) => gap.state !== OPEN);
    return `, gaps ${closed.length} closed${closed.length
      ? ` (${closed.map((gap) => `${gap.sourceNodeId} ${gap.dof} ${gap.state === 'CLOSED+' ? '+' : '-'}${formatMm(gap.gap)} mm`).join(', ')})`
      : ''} / ${all.length - closed.length} open`;
  };
  const perCase = record.cases.map((row) => `${row.caseId}: ${row.liftedOff.length} lifted off`
    + `${row.liftedOff.length ? ` (${row.liftedOff.map((lift) => lift.sourceNodeId).join(', ')})` : ''}`
    + `${gapText(row)}, ${row.solveCount} solve(s), ${row.status}`).join('; ');
  const linear = [
    record.linearizedSpringCount ? `${record.linearizedSpringCount} one-way spring(s) kept linear` : '',
    record.linearizedGapCount ? `${record.linearizedGapCount} gap(s) with unresolved length unit kept closed` : '',
  ].filter(Boolean).join('; ');
  const warning = record.status === LFEA_UNILATERAL_ACTIVE_SET_STATUS.CONVERGED
    ? '' : ' Did not converge: the last solved state is shown.';
  return `One-way and gapped supports solved by active-set iteration (${LFEA_UNILATERAL_ACTIVE_SET_SOURCE}): `
    + `${record.candidateCount} one-way, ${record.gapCandidateCount ?? 0} gapped; ${perCase}. `
    + 'Lifted-off supports and open gaps carry zero; closed gaps hold the pipe at the gap distance.'
    + `${linear ? ` ${linear}.` : ''}${friction}${warning} ${LFEA_UNILATERAL_ACTIVE_SET_REVIEWER}.`;
}

function formatMm(metres) { return String(Math.round(metres * 1e4) / 10); }
