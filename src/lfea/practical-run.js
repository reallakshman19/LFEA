import { publishLfeaDerivedSupportActions } from './derived-support-authority.js';
import { rerunLfeaPracticalB31Check, runLfeaPracticalB31Check as runPracticalB31Check } from './practical-b31-check.js';

/**
 * Practical-run publications that follow every archived Run
 * (docs/PRACTICAL_ANALYSIS_POLICY.md): derived support actions, then the
 * B31.3 sustained check when the user has entered Sc/Sh. Neither ever blocks
 * Results.
 */
export function publishLfeaPracticalExtras(runtime) {
  publishLfeaDerivedSupportActions(runtime);
  rerunLfeaPracticalB31Check(runtime);
}

/**
 * The Code checks tab's Run button. Publishing moves the app to Results; the
 * user asked from Code checks, and the summary of the check is shown there,
 * so come back to it.
 */
export function runLfeaPracticalB31Check(runtime, allowables) {
  const status = runPracticalB31Check(runtime, allowables);
  runtime.layout?.activate('code');
  return status;
}
