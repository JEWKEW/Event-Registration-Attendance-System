import { test, expect } from '@playwright/test';

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'local-demo-only';

test.describe('F-16 Student Attendance History (TEST-114)', () => {
  test('TEST-114: (AC-90) stu1 sees history badges/summary and stu4 sees distinct empty state', async ({ page }) => {
    // 1. stu1 has attended E-09 in deterministic seed
    await page.goto('/login');
    await page.locator('input[type="email"]').fill('stu1@demo.kmutt.test');
    await page.locator('input[type="password"]').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).click();

    await page.waitForURL(/\/events/);
    await page.getByRole('link', { name: 'Attendance History' }).click();
    await page.waitForURL(/\/me\/history/);

    await expect(page.getByRole('heading', { name: 'Attendance History' })).toBeVisible();
    await expect(page.getByTestId('summary-attended')).toBeVisible();
    await expect(page.getByTestId('history-item').first()).toBeVisible();

    // 2. Logout and verify empty state on stu4
    await page.getByRole('button', { name: 'Logout' }).click();
    await page.waitForURL(/\/login/);

    await page.locator('input[type="email"]').fill('stu4@demo.kmutt.test');
    await page.locator('input[type="password"]').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).click();
    await page.waitForURL(/\/events/);

    await page.getByRole('link', { name: 'Attendance History' }).click();
    await page.waitForURL(/\/me\/history/);
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await expect(page.getByText(/No past event history yet/i)).toBeVisible();
  });
});
