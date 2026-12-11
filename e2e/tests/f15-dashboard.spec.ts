import { test, expect } from '@playwright/test';

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'local-demo-only';

test.describe('F-15 Organizer Dashboard (TEST-109)', () => {
  test('TEST-109: (AC-86) org1 opens /organizer/dashboard, sees KPIs, and navigates to an event summary', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]').fill('org1@demo.kmutt.test');
    await page.locator('input[type="password"]').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).click();

    await page.waitForURL(/\/organizer\/events/);
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await page.waitForURL(/\/organizer\/dashboard/);

    await expect(page.getByRole('heading', { name: 'Organizer Dashboard' })).toBeVisible();
    await expect(page.getByTestId('kpi-total-events')).toBeVisible();
    await expect(page.getByTestId('kpi-active-regs')).toBeVisible();
    await expect(page.getByTestId('kpi-attendance-rate')).toBeVisible();

    const summaryLink = page.getByRole('link', { name: /View Summary/i }).first();
    await expect(summaryLink).toBeVisible();
    await summaryLink.click();
    await page.waitForURL(/\/organizer\/events\/.+\/summary/);
    await expect(page.getByText('Attendance Summary', { exact: true })).toBeVisible();
  });
});
