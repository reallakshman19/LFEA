import { buildLfeaB31CodeSummary } from './native-b31-summary.js';

/**
 * Render the code-check summary (native-b31-summary.js) for the Code checks
 * tab. Returns null when no current check is published, so the tab shows
 * only the Run controls until there is something to summarise.
 */
export function lfeaB31SummaryPanel(doc, b31State, preFlight) {
  if (b31State?.publicationCurrentness === 'STALE') {
    const stale = doc.createElement('p');
    stale.className = 'lfea-b31-summary__stale';
    stale.dataset.role = 'lfea-b31-summary-stale';
    stale.textContent = 'The last code check is out of date for the current model or run. Run the code check again.';
    return stale;
  }
  const summary = buildLfeaB31CodeSummary(b31State, preFlight);
  if (!summary) return null;
  const section = doc.createElement('section');
  section.className = 'lfea-b31-summary';
  section.dataset.role = 'lfea-b31-summary';
  section.dataset.verdict = summary.pass ? 'PASS' : 'FAIL';

  const verdict = doc.createElement('p');
  verdict.className = 'lfea-b31-summary__verdict';
  verdict.dataset.role = 'lfea-b31-summary-verdict';
  const badge = doc.createElement('strong');
  badge.textContent = summary.pass ? 'PASS' : 'FAIL';
  verdict.append(badge, ` ${summary.pass
    ? `All ${summary.checkCount} checks are within their allowable.`
    : `${summary.overCount} of ${summary.checkCount} checks are over their allowable.`} Highest ratio ${ratio(summary.maxRatio)}.`);
  section.append(verdict);

  const cards = doc.createElement('div');
  cards.className = 'lfea-b31-summary__cards';
  for (const category of summary.categories) cards.append(categoryCard(doc, category));
  if (summary.expansionEnvelope) cards.append(envelopeCard(doc, summary.expansionEnvelope));
  section.append(cards);

  section.append(subheading(doc, `Highest ${summary.top.length} ratios`));
  section.append(resultTable(doc, summary.top));

  if (summary.rows.length > summary.top.length) {
    const all = doc.createElement('details');
    all.dataset.role = 'lfea-b31-summary-all';
    const label = doc.createElement('summary');
    label.textContent = `All ${summary.checkCount} checks, highest ratio first`;
    all.append(label);
    // 888 rows on BM4_L: build them only when asked for.
    all.addEventListener('toggle', () => {
      if (all.open && all.childElementCount === 1) all.append(resultTable(doc, summary.rows));
    });
    section.append(all);
  }

  const note = doc.createElement('p');
  note.className = 'lfea-b31-summary__note';
  note.textContent = 'Ratio = calculated stress / allowable, as published by the code check. '
    + 'Full code-result evidence (factors, rules, identities) is on the Results tab. Allowables entered by user; NOT ENGINEER-REVIEWED.';
  section.append(note);
  return section;
}

function categoryCard(doc, category) {
  const row = category.governing;
  const card = doc.createElement('div');
  card.className = 'lfea-b31-summary__card';
  card.dataset.role = 'lfea-b31-summary-card';
  card.dataset.category = category.category;
  card.dataset.over = category.overCount > 0 ? 'true' : 'false';
  const title = doc.createElement('span');
  title.className = 'lfea-b31-summary__card-title';
  title.textContent = `${category.label} · ${category.checkCount} checks`;
  const value = doc.createElement('strong');
  value.textContent = ratio(row.ratio);
  const detail = doc.createElement('span');
  detail.className = 'lfea-b31-summary__card-detail';
  detail.textContent = `${mpa(row.stressMpa)} of ${mpa(row.allowableMpa)} MPa · ${row.kind ?? 'Element'} ${row.elementId} end ${row.end}`
    + `${row.node ? `, node ${row.node}` : ''} · ${row.caseLabel}`
    + (category.overCount ? ` · ${category.overCount} over` : '');
  card.append(title, value, detail);
  return card;
}

/** The sealed expansion envelope over T1-T3 (native-b31-expansion-envelope.js). */
function envelopeCard(doc, envelope) {
  const { record, governing } = envelope;
  const card = doc.createElement('div');
  card.className = 'lfea-b31-summary__card';
  card.dataset.role = 'lfea-b31-summary-envelope';
  card.dataset.category = 'EXPANSION_ENVELOPE';
  card.dataset.over = record.overCount > 0 ? 'true' : 'false';
  card.title = record.basis;
  const title = doc.createElement('span');
  title.className = 'lfea-b31-summary__card-title';
  title.textContent = `Expansion envelope · ${record.pointCount} points over ${record.operatingCaseIds.length} operating cases`;
  const value = doc.createElement('strong');
  value.textContent = ratio(governing.ratio);
  const detail = doc.createElement('span');
  detail.className = 'lfea-b31-summary__card-detail';
  detail.textContent = `${mpa(governing.stressMpa)} of ${mpa(governing.allowableMpa)} MPa · ${governing.kind ?? 'Element'} ${governing.elementId} end ${governing.end}`
    + `${governing.node ? `, node ${governing.node}` : ''} · ${governing.caseLabel}`
    + ` · governs at ${record.governingCaseCounts.map((row) => `${row.caseId} ${row.pointCount}`).join(', ')}`
    + (record.overCount ? ` · ${record.overCount} over` : '')
    + ' · per-temperature ranges only (LFEA_EXPANSION_ENVELOPE_PER_TEMPERATURE)';
  card.append(title, value, detail);
  return card;
}

function resultTable(doc, rows) {
  const wrap = doc.createElement('div');
  wrap.className = 'lfea-b31-summary__table-wrap';
  const table = doc.createElement('table');
  table.className = 'lfea-journey-table lfea-b31-summary__table';
  const head = doc.createElement('tr');
  for (const label of ['#', 'Type', 'Element', 'End', 'Node', 'Case', 'Stress [MPa]', 'Allowable [MPa]', 'Ratio']) {
    const th = doc.createElement('th'); th.textContent = label; head.append(th);
  }
  table.append(head);
  for (const row of rows) {
    const tr = doc.createElement('tr');
    tr.dataset.over = row.over ? 'true' : 'false';
    tr.dataset.checkId = row.checkId;
    for (const value of [row.rank, row.categoryLabel, `${row.kind ?? ''} ${row.elementId}`.trim(), row.end,
      row.node ?? '—', row.caseLabel, mpa(row.stressMpa), mpa(row.allowableMpa)]) {
      const td = doc.createElement('td'); td.textContent = String(value); tr.append(td);
    }
    tr.append(ratioCell(doc, row.ratio));
    table.append(tr);
  }
  wrap.append(table);
  return wrap;
}

function ratioCell(doc, value) {
  const td = doc.createElement('td');
  td.className = 'lfea-b31-summary__ratio';
  const bar = doc.createElement('span');
  bar.className = 'lfea-b31-summary__bar';
  bar.style.width = `${Math.min(100, Math.max(0, value * 100)).toFixed(1)}%`;
  bar.dataset.band = value > 1 ? 'over' : value > 0.9 ? 'high' : 'ok';
  const text = doc.createElement('span');
  text.textContent = ratio(value);
  td.append(bar, text);
  return td;
}

function subheading(doc, text) {
  const node = doc.createElement('h3');
  node.textContent = text;
  return node;
}

/** Three significant figures, never exponent notation for engineering values. */
function mpa(value) {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  const decimals = Math.max(0, 2 - Math.floor(Math.log10(abs)));
  return value.toFixed(Math.min(decimals, 4));
}
function ratio(value) {
  return Number.isFinite(value) ? value.toFixed(value >= 10 ? 1 : 2) : '—';
}
