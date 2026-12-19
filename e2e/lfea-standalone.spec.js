import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  lfeaStandaloneInputXmlX,
  lfeaStandaloneInputXmlY,
  lfeaStandaloneMalformedInputXml,
} from './fixtures/lfea-standalone-inputxml-fixtures.js';
// CI runs this file only, and workflow files are outside a PR's scope
// (lfea-standalone-main-sync-check), so the real-model journey rides along.
import './lfea-standalone-real-model.spec.js';

const LFEA_URL = '/LFEA/lfea.html';
const STATUS = '[data-role="lfea-standalone-status"]';
const SOURCE_INPUT = 'section[data-view-id="source"] [data-role="linear-piping-inputxml-source-file"]';
const view = (id) => `section[data-view-id="${id}"]`;
const historyRow = (runId) => `${view('history')} tr[data-run-id="${runId}"]`;

async function openStandalone(page) {
  await page.goto(LFEA_URL);
  await expect(page.locator('[data-role="lfea-standalone-shell"]')).toBeVisible();
  await expect(page.locator('[data-role="lafea-consumer-root"]')).toHaveCount(0);
  await expect(page.locator('[data-role="lfea-consumer-root"]')).toHaveCount(1);
}

async function uploadXml(page, name, content) {
  await page.locator(SOURCE_INPUT).setInputFiles({
    name,
    mimeType: 'text/xml',
    buffer: Buffer.from(content),
  });
}

async function authorizeIfRequired(page) {
  const run = page.getByRole('button', { name: 'Run native analysis' });
  if (await run.isEnabled()) return;

  await page.locator('button[data-view-id="source"]').click();
  const authorize = page.getByRole('button', { name: 'Accept Native Pre-flight Limitations' });
  await expect(authorize).toBeVisible();
  await page.locator('[data-role="linear-piping-inputxml-reviewer"]').fill('LFEA-STANDALONE-E2E-REVIEWER');
  await page.locator('[data-role="linear-piping-inputxml-review-reason"]').fill(
    'Browser qualification accepts the complete disclosed conditional limitation set for this fixture.',
  );
  await authorize.click();
  await expect(page.locator('[data-role="linear-piping-inputxml-source-workflow"]'))
    .toHaveAttribute('data-pre-flight-authorized', 'true');

  await page.locator('button[data-view-id="analysis"]').click();
  await expect(run).toBeEnabled();
}

async function runNative(page) {
  await page.locator('button[data-view-id="analysis"]').click();
  const run = page.getByRole('button', { name: 'Run native analysis' });
  await authorizeIfRequired(page);
  await run.click();
  const results = page.locator(view('results'));
  await expect(results).toBeVisible();
  // One load case and one report at a time: raw displacements first.
  const report = results.locator('[data-role="lfea-results-report"]');
  await report.getByRole('button', { name: 'Displacements' }).click();
  await expect(report).toHaveAttribute('data-report-id', 'DISPLACEMENTS');
  await expect(report.getByText(/RAW_B3\.3_DISPLACEMENT/u)).toBeVisible();
  await expect(results.locator('[data-role="lfea-results-case-select"] option')).not.toHaveCount(0);
  await report.getByRole('button', { name: 'Element forces' }).click();
  await expect(report.getByText(/RECOVERED_B3\.4_ELEMENT_ACTION/u)).toBeVisible();
  await expect(report.locator('[data-role="lfea-results-report-max"]')).toBeVisible();
}

async function createDossier(page) {
  await page.locator('button[data-view-id="verification"]').click();
  const verification = page.locator(view('verification'));
  await expect(verification.getByRole('heading', { name: 'Native piping Verification' })).toBeVisible();
  await expect(verification.getByText('CURRENT', { exact: true }).first()).toBeVisible();
  const create = verification.getByRole('button', { name: 'Create current evidence dossier' });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(verification.getByText('CURRENT_EVIDENCE_ONLY', { exact: true })).toBeVisible();
  await expect(verification.getByText('NO', { exact: true })).toBeVisible();
  await expect(verification.getByText('SUPPORT_ACTIONS_PUBLICATION_BLOCKED')).toHaveCount(0);
  await expect(verification.getByText('B31_CODE_PUBLICATION_BLOCKED').first()).toBeVisible();
}

async function historyRunIds(page) {
  await page.locator('button[data-view-id="history"]').click();
  const rows = page.locator(`${view('history')} tr[data-run-id]`);
  return rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-run-id')).filter(Boolean));
}

test.describe('LFEA standalone governed browser journey', () => {
  // Two runs, a code check and a reload: allow for a loaded CI runner.
  test.describe.configure({ timeout: 120000 });
  test('Source → Run → Results → Verification/Dossier → stale → rerun → Compare → reload', async ({ page }) => {
    await openStandalone(page);

    await uploadXml(page, 'standalone-x.xml', lfeaStandaloneInputXmlX());
    await expect(page.locator(STATUS)).not.toContainText('Import a governed');
    await expect(page.getByText(/standalone-x\.xml/i)).toBeVisible();

    await page.locator('button[data-view-id="review"]').click();
    await expect(page.locator(view('review'))).toBeVisible();
    // Findings are grouped by issue under a three-way triage, not listed once per element.
    const errorCheck = page.locator('[data-role="lfea-common-error-check-panel"]');
    await expect(errorCheck.getByRole('heading', { name: 'Engineering Error Check' })).toBeVisible();
    await expect(errorCheck.locator('[data-role="lfea-common-error-check-triage-card"]')).toHaveCount(3);
    await page.locator('button[data-view-id="model"]').click();
    await expect(page.locator(view('model'))).toBeVisible();
    // The Model tab draws the imported piping geometry.
    const geometry = page.locator(`${view('model')} [data-role="lfea-model-review-root"] svg`);
    await expect(geometry).toBeVisible();
    await expect(geometry.locator('.lfea-geometry-review__segment').first()).toBeAttached();

    await runNative(page);
    const results = page.locator(view('results'));
    await results.getByRole('button', { name: 'Support actions Fa / Fl / Fv' }).click();
    // Practical analysis: support actions publish from derived, labelled supports.
    await expect(results.locator('[data-role="lfea-results-report"]')
      .getByText(/DERIVED from the model restraints used by the solve/u)).toBeVisible();
    await expect(results.getByText('GOVERNED_INTERFACE_SET_REQUIRED')).toHaveCount(0);
    // Readiness and identities are folded under Run evidence.
    await results.locator('[data-role="lfea-results-evidence"] > summary').click();
    await expect(results.getByText('COMPONENT_CODE_POINT_RECOVERY_REQUIRED').first()).toBeVisible();
    // One-way supports: the active-set basis is always stated on Results.
    await expect(results.locator('[data-role="lfea-results-unilateral-basis"]'))
      .toContainText('LFEA_UNILATERAL_ACTIVE_SET_ITERATION');
    await createDossier(page);

    // Code checks: the Run button stays on the tab and opens with a summary.
    await page.locator('button[data-view-id="code"]').click();
    await page.locator('[data-role="lfea-b31-sc-input"]').fill('138');
    await page.locator('[data-role="lfea-b31-sh-input"]').fill('138');
    await page.locator('[data-role="lfea-b31-quick-run-button"]').click();
    await expect(page.locator(view('code'))).toBeVisible();
    await expect(page.locator('[data-role="lfea-b31-summary-verdict"]')).toContainText(/checks? (are|is) (within|over)/u);
    await expect(page.locator('[data-role="lfea-b31-summary-card"]').first()).toBeVisible();

    let runs = await historyRunIds(page);
    expect(runs.length).toBe(1);
    const firstRun = runs[0];
    await expect(page.locator(historyRow(firstRun))).toContainText('CURRENT');

    await page.locator('button[data-view-id="source"]').click();
    await uploadXml(page, 'standalone-y.xml', lfeaStandaloneInputXmlY());
    await page.locator('button[data-view-id="verification"]').click();
    const verification = page.locator(view('verification'));
    await expect(verification.getByText('CURRENT_RAW_EXECUTION_REQUIRED').first()).toBeVisible();
    await expect(verification.getByRole('button', { name: 'Create current evidence dossier' })).toHaveCount(0);

    runs = await historyRunIds(page);
    await expect(page.locator(historyRow(firstRun))).toContainText('STALE');

    await runNative(page);
    runs = await historyRunIds(page);
    expect(runs.length).toBe(2);
    const secondRun = runs.find((runId) => runId !== firstRun);
    expect(secondRun).toBeTruthy();
    await expect(page.locator(historyRow(secondRun))).toContainText('CURRENT');

    await page.locator('button[data-view-id="compare"]').click();
    const comparison = page.locator(view('compare'));
    await comparison.locator('[data-role="lfea-compare-left"]').selectOption(firstRun);
    await comparison.locator('[data-role="lfea-compare-right"]').selectOption(secondRun);
    await comparison.getByRole('button', { name: 'Compare selected runs' }).click();
    await expect(comparison.getByText('NOT_DIRECTLY_COMPARABLE', { exact: true }).first()).toBeVisible();
    await expect(comparison.getByText('BASIS_MISMATCH').first()).toBeVisible();

    // The imported model is not saved, so a reload asks first.
    let dialogType = null;
    page.once('dialog', async (dialog) => {
      dialogType = dialog.type();
      await dialog.accept();
    });
    await page.reload();
    expect(dialogType).toBe('beforeunload');
    await expect(page.locator('[data-role="lfea-standalone-shell"]')).toBeVisible();
    await expect(page.locator(STATUS)).toContainText('Recent source metadata only');
    await expect(page.locator(STATUS)).toContainText('Re-import is required');
    await expect(page.getByText('CURRENT_EVIDENCE_ONLY', { exact: true })).toHaveCount(0);

    // Both runs were saved in this browser: they come back, STALE, and can be compared.
    await page.locator('button[data-view-id="history"]').click();
    const savedRows = page.locator(`${view('history')} tr[data-run-id]`);
    await expect(savedRows).toHaveCount(2);
    await expect(page.locator(`${view('history')} tr[data-origin="RESTORED"][data-relation="STALE"]`)).toHaveCount(2);
    await expect(page.locator(historyRow(firstRun))).toContainText('Saved (restored)');
    await page.locator('button[data-view-id="compare"]').click();
    await comparison.locator('[data-role="lfea-compare-left"]').selectOption(firstRun);
    await comparison.locator('[data-role="lfea-compare-right"]').selectOption(secondRun);
    await comparison.getByRole('button', { name: 'Compare selected runs' }).click();
    await expect(comparison.getByText('NOT_DIRECTLY_COMPARABLE', { exact: true }).first()).toBeVisible();

    // Clear forgets them, after a second click.
    await page.locator('button[data-view-id="history"]').click();
    const clear = page.locator('[data-role="lfea-history-clear-saved"]');
    await clear.click();
    await expect(clear).toContainText('Delete 2 saved run(s) from this browser');
    await clear.click();
    await expect(savedRows).toHaveCount(0);
    await page.reload();
    await page.locator('button[data-view-id="history"]').click();
    await expect(page.locator('[data-role="lfea-history-storage"]')).toContainText('0 saved');
    await expect(savedRows).toHaveCount(0);
  });

  test('malformed source cannot become runnable engineering authority', async ({ page }) => {
    await openStandalone(page);
    await uploadXml(page, 'malformed.xml', lfeaStandaloneMalformedInputXml());

    const source = page.locator(view('source'));
    await expect(source).toContainText('UNIT AUTHORITY REQUIRED');
    await source.getByRole('button', { name: 'Authorize Source Unit' }).click();
    await expect(source).toContainText(/rejected|failed closed|invalid|block/i);

    await page.locator('button[data-view-id="analysis"]').click();
    await expect(page.getByRole('button', { name: 'Run native analysis' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Create current evidence dossier' })).toHaveCount(0);
  });

  // WCAG 2 A/AA rules from axe-core: no serious or critical violation on any
  // tab, before and after a model is loaded and run.
  test('accessibility: no serious or critical axe violations on any tab', async ({ page }) => {
    await openStandalone(page);
    const tabs = page.getByRole('tablist', { name: 'LFEA workflow' }).getByRole('tab');
    await expect(tabs).toHaveCount(9);
    await expect(page.getByRole('tab', { name: 'Source' })).toHaveAttribute('aria-selected', 'true');
    const findings = [];
    async function scan(label) {
      for (const id of ['source', 'review', 'model', 'analysis', 'results', 'code', 'verification', 'history', 'compare']) {
        await page.locator(`button[data-view-id="${id}"]`).click();
        const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        for (const v of result.violations.filter((row) => ['serious', 'critical'].includes(row.impact))) {
          findings.push(`${label}/${id}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        }
      }
    }
    await scan('empty');
    await uploadXml(page, 'standalone-x.xml', lfeaStandaloneInputXmlX());
    await expect(page.locator(STATUS)).not.toContainText('Import a governed');
    await runNative(page);
    await scan('run');
    const unique = [...new Set(findings)];
    expect(unique, unique.join('\n')).toEqual([]);
  });
});
