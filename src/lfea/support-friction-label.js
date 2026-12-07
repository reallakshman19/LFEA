import {
  LFEA_SUPPORT_FRICTION_REVIEWER,
  LFEA_SUPPORT_FRICTION_SETTING_DEFAULT,
  LFEA_SUPPORT_FRICTION_SOURCE,
  LFEA_SUPPORT_FRICTION_STATUS,
} from './support-friction.js';

const SKIPPED = new Set([
  LFEA_SUPPORT_FRICTION_STATUS.SWITCHED_OFF,
  LFEA_SUPPORT_FRICTION_STATUS.NOT_A_WEIGHT_CASE,
  LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE,
]);

/**
 * One line for the Results basis on support friction (support-friction.js),
 * from the run's sealed active-set record, or null when the model gives no
 * friction coefficient.
 */
export function lfeaSupportFrictionLabel(record) {
  if (!record) return null;
  const block = record.supportFriction;
  const count = record.frictionNotAppliedCount ?? 0;
  if (!block) return count ? `${count} support friction coefficient(s) not applied: those supports slide freely.` : null;
  const setting = block.settingSourceId === LFEA_SUPPORT_FRICTION_SETTING_DEFAULT
    ? `on by default (${LFEA_SUPPORT_FRICTION_SETTING_DEFAULT})` : `set on the Model tab (${block.settingSourceId})`;
  if (!block.enabled) {
    return count ? `Support friction switched off (${block.settingSourceId}): ${count} friction coefficient(s) not applied, `
      + `those supports slide freely. ${LFEA_SUPPORT_FRICTION_REVIEWER}.` : null;
  }
  const notApplied = block.notApplied.length === 0 ? '' : ` ${block.notApplied.length} friction coefficient(s) not applied `
    + `(${block.notApplied.map((row) => `${row.sourceNodeId}: ${row.reason}`).join(', ')}): those supports slide freely.`;
  if (block.restraintCount === 0) return notApplied ? `${notApplied.trim()} ${LFEA_SUPPORT_FRICTION_REVIEWER}.` : null;
  const solved = record.cases.filter((row) => row.friction && !SKIPPED.has(row.friction.status));
  const perCase = solved.map((row) => `${row.caseId}: ${row.friction.stickCount} stick, ${row.friction.slipCount} slip, `
    + `${row.friction.solveCount} solve(s), ${row.friction.status}`).join('; ');
  const without = record.cases.filter((row) => row.friction?.status === LFEA_SUPPORT_FRICTION_STATUS.NOT_A_WEIGHT_CASE)
    .map((row) => row.caseId);
  const seismic = record.uniformLoadFrictionFree;
  const unsettled = solved.filter((row) => ![LFEA_SUPPORT_FRICTION_STATUS.CONVERGED, LFEA_SUPPORT_FRICTION_STATUS.NOT_APPLICABLE]
    .includes(row.friction.status)).map((row) => row.caseId);
  return `Support friction at ${block.restraintCount} support restraint(s), ${setting}, solved per weight case `
    + `(${LFEA_SUPPORT_FRICTION_SOURCE}; CAESAR's friction law with its default friction stiffness, 1,000,000 lb/in): `
    + `${perCase || 'no weight case run'}.${without.length ? ` No friction in ${without.join(', ')} (not weight cases).` : ''}`
    + `${seismic ? ` No friction in ${seismic.caseIds.join(', ')} (uniform-load cases and their W+P1+T1 twin, as CAESAR ran them: ${seismic.sourceId}).` : ''}`
    + `${unsettled.length ? ` Did not converge in ${unsettled.join(', ')}: the last solved state is shown.` : ''}`
    + `${notApplied} ${LFEA_SUPPORT_FRICTION_REVIEWER}.`;
}
