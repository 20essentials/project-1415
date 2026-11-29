import { test, expect } from '@playwright/test';

test('language dropdown opens and navigates without client errors', async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('requestfailed', (request) => {
    failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? 'unknown error'}`);
  });

  await page.goto('/');
  await page.waitForTimeout(3000);

  const selector = page.locator('.lang-selector').first();
  await selector.locator('summary').click();
  await expect(selector).toHaveAttribute('open', '');
  await expect(selector.locator('.lang-menu')).toBeVisible();

  await selector.locator('a[hreflang="es"]').click();
  await expect(page).toHaveURL(/\/es\/?$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(selector.locator('summary span[aria-hidden="true"]')).toHaveText('ES');
  await page.waitForTimeout(3000);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(failedRequests).toEqual([]);
});
