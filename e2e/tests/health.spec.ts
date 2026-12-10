import { test, expect } from '@playwright/test';

test.describe('E2E Harness Baseline Smoke', () => {
  test('GET /api/health returns 200 ok and /login renders login form', async ({ page, request }) => {
    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const body = await healthRes.json();
    expect(body.status).toBe('ok');
    expect(typeof body.version).toBe('string');

    await page.goto('/login');
    await expect(page.getByRole('button', { name: /sign in|log in/i })).toBeVisible();
  });
});
