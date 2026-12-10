import { test, expect } from '@playwright/test';

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'local-demo-only';

test.describe('F-17 Mobile 375px Responsiveness & UI States (TEST-117 / NFR-10)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  async function assertNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    expect(
      metrics.scrollWidth,
      `${label} must not overflow horizontally at 375px (scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth})`
    ).toBeLessThanOrEqual(metrics.clientWidth);
  }

  test('TEST-117a: (AC-93) student screens have zero horizontal overflow at 375px and render distinct Empty and Error+Retry states', async ({ page }) => {
    await page.goto('/login');
    await assertNoHorizontalOverflow(page, '/login');

    await page.locator('input[type="email"]').fill('stu1@demo.kmutt.test');
    await page.locator('input[type="password"]').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).click();
    await page.waitForURL(/\/events/);
    await assertNoHorizontalOverflow(page, '/events');

    await page.goto('/me/registrations');
    await expect(page.getByRole('heading', { name: 'My Registrations' })).toBeVisible();
    await assertNoHorizontalOverflow(page, '/me/registrations');

    // Mock 500 error on /api/events -> assert visible Error + Retry button
    await page.route('**/api/events', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', details: [] }
        })
      });
    });
    await page.goto('/events');
    await expect(page.getByText(/An unexpected error occurred/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Retry/i })).toBeVisible();
    await page.unroute('**/api/events');

    // Mock empty list on /api/events -> assert distinct Empty state
    await page.route('**/api/events', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ events: [] })
      });
    });
    await page.goto('/events');
    await expect(page.getByText(/No upcoming events/i)).toBeVisible();
    await page.unroute('**/api/events');
  });

  test('TEST-117b: (AC-93) organizer screens have zero horizontal overflow at 375px', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]').fill('org1@demo.kmutt.test');
    await page.locator('input[type="password"]').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).click();
    await page.waitForURL(/\/organizer\/events/);
    await assertNoHorizontalOverflow(page, '/organizer/events');

    await page.goto('/organizer/events/new');
    await expect(page.getByRole('heading', { name: /Create/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, '/organizer/events/new');
  });
});
