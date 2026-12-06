import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * A real CAESAR II model through the standalone app, as an alpha tester
 * would use it: BM4_L.ACCDB from the Source tab, the grouped Error Check,
 * one Run on app defaults, the Results pickers, and the B31.3 code check.
 */
const BM4L = fileURLToPath(new URL('../benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB', import.meta.url));
const view = (id) => `section[data-view-id="${id}"]`;
const TALLY = /\d+ distinct issues? across \d+ findings?, (none|\d+) blocking; \d+ checks? passed/u;

test.describe('LFEA standalone real CAESAR II model (BM4_L)', () => {
  test.describe.configure({ timeout: 300000 });

  test('ACCDB → Review → Run → Results → Code checks', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('/LFEA/lfea.html');

    // Alpha label, known limitations and a feedback path on every tab.
    const notice = page.locator('[data-role="lfea-alpha-notice"]');
    await expect(notice).toContainText('ALPHA');
    await expect(notice).toContainText('not for design sign-off');
    await notice.locator('[data-role="lfea-alpha-limitations"] > summary').click();
    await expect(notice).toContainText('Support friction (a friction coefficient on a support) acts in the weight cases only');
    await expect(notice.locator('[data-role="lfea-alpha-report-issue"]'))
      .toHaveAttribute('href', /github\.com\/reallakshman19\/LFEA\/issues/u);

    await page.locator('[data-role="linear-piping-inputxml-source-file"]').setInputFiles(BM4L);
    const sourceTally = page.locator('[data-role="linear-piping-inputxml-findings-summary"]');
    await expect(sourceTally).toContainText(TALLY, { timeout: 120000 });

    // Source and Review state the same tally for the same model.
    await page.locator('button[data-view-id="review"]').click();
    const reviewTally = page.locator('[data-role="lfea-common-error-check-summary"]');
    await expect(reviewTally).toContainText(TALLY);
    const sourceText = (await sourceTally.textContent()).match(TALLY)[0];
    const reviewText = (await reviewTally.textContent()).match(TALLY)[0];
    expect(reviewText).toBe(sourceText);

    // The Bourdon setting is on the Model tab: the labelled default until chosen.
    await page.locator('button[data-view-id="model"]').click();
    await expect(page.locator('[data-role="lfea-bourdon-mode"]')).toHaveValue('');
    await expect(page.locator('[data-role="lfea-bourdon-label"]')).toContainText("CAESAR's own default is NONE");
    // Support friction is on by default, with a switch on the same tab.
    await expect(page.locator('[data-role="lfea-support-friction-mode"]')).toHaveValue('');
    await expect(page.locator('[data-role="lfea-support-friction-label"]')).toContainText('LFEA_SUPPORT_FRICTION_DEFAULT_ON');
    // BM4_L's T2, T3 and hydrotest are offered as cases, not requested by default;
    // the hydrotest names its water default.
    const caseBox = (caseId) => page.locator(`[data-role="lfea-load-case-checkbox"][data-case-id="${caseId}"]`);
    await expect(caseBox('IXP-WPT')).toBeChecked();
    for (const caseId of ['IXP-WPT2', 'IXP-WPT3', 'IXP-HYD']) await expect(caseBox(caseId)).not.toBeChecked();
    await expect(page.locator('tr', { has: caseBox('IXP-HYD') })).toContainText('LFEA_HYDROTEST_WATER_DEFAULT');

    await page.locator('button[data-view-id="analysis"]').click();
    const run = page.getByRole('button', { name: 'Run native analysis' });
    await expect(run).toBeEnabled({ timeout: 60000 });
    await run.click();

    const results = page.locator(view('results'));
    await expect(results).toBeVisible({ timeout: 180000 });
    const report = results.locator('[data-role="lfea-results-report"]');
    await report.getByRole('button', { name: 'Displacements' }).click();
    await expect(report).toHaveAttribute('data-report-id', 'DISPLACEMENTS');
    // App defaults request weight, sustained and operating cases.
    expect(await results.locator('[data-role="lfea-results-case-select"] option').count())
      .toBeGreaterThanOrEqual(3);
    await expect(report.locator('[data-role="lfea-results-report-max"]')).toBeVisible();
    await report.getByRole('button', { name: 'Restraint loads' }).click();
    await expect(report).toHaveAttribute('data-report-id', 'RESTRAINT_LOADS');
    // BM4_L's supports carry friction coefficients: the weight cases solve with friction.
    await results.locator('[data-role="lfea-results-evidence"] > summary').click();
    await expect(results.locator('[data-role="lfea-results-unilateral-basis"]'))
      .toContainText('LFEA_SUPPORT_FRICTION_COULOMB_ITERATION');

    await page.locator('button[data-view-id="code"]').click();
    await page.locator('[data-role="lfea-b31-sc-input"]').fill('138');
    await page.locator('[data-role="lfea-b31-sh-input"]').fill('138');
    await page.locator('[data-role="lfea-b31-quick-run-button"]').click();
    await expect(page.locator(view('code'))).toBeVisible();
    const verdict = page.locator('[data-role="lfea-b31-summary-verdict"]');
    await expect(verdict).toContainText(/\d{3,} checks? (are|is) (within|over)/u, { timeout: 120000 });
    // Sustained and expansion both run on BM4_L's default cases.
    await expect(page.locator('[data-role="lfea-b31-summary-card"]')).toHaveCount(2);

    // Leaving would lose the imported model: the page asks first.
    let dialogType = null;
    page.once('dialog', async (dialog) => {
      dialogType = dialog.type();
      await dialog.accept();
    });
    await page.reload();
    expect(dialogType).toBe('beforeunload');
    await expect(page.locator('[data-role="lfea-standalone-shell"]')).toBeVisible();

    // The BM4_L run and its code check were saved in this browser and come back.
    await page.locator('button[data-view-id="history"]').click();
    const saved = page.locator(`${view('history')} tr[data-origin="RESTORED"][data-relation="STALE"]`);
    await expect(saved).toHaveCount(1);
    await expect(saved).toContainText('BM4_L.ACCDB');
    await expect(saved).toContainText('B31_CODE');

    expect(pageErrors).toEqual([]);
  });
});
