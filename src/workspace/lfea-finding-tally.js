/**
 * One count of pre-flight findings for every surface that states one.
 *
 * The Source tab and the Review tab's Error Check used to count differently:
 * Source counted the findings that are not PASS, while the Error Check
 * headline counted every governed row, passed checks included. So the same
 * model read "158 findings" on one tab and "1179 findings" on the next.
 * Both now state this tally: findings are the rows that are not PASS,
 * a distinct issue is one code at one disposition, and passed checks are
 * counted separately.
 */
export function lfeaFindingTally(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const open = list.filter((row) => row?.disposition !== 'PASS');
  return Object.freeze({
    findings: open.length,
    distinctIssues: new Set(open.map((row) => `${row.code}::${row.disposition}`)).size,
    blocking: open.filter((row) => row.disposition === 'BLOCK').length,
    passed: list.length - open.length,
  });
}

export function lfeaFindingTallyText(tally) {
  const issues = `${tally.distinctIssues} distinct issue${tally.distinctIssues === 1 ? '' : 's'}`;
  const findings = `${tally.findings} finding${tally.findings === 1 ? '' : 's'}`;
  const blocking = tally.blocking === 0 ? 'none blocking' : `${tally.blocking} blocking`;
  const passed = `${tally.passed} check${tally.passed === 1 ? '' : 's'} passed`;
  return `${issues} across ${findings}, ${blocking}; ${passed}`;
}
