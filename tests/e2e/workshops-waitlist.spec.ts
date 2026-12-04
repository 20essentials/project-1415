import { test, expect, type Page } from '@playwright/test';
// Waitlist fallback: the native Bookings Waitlist API is event-session-only
// (see step-51 Resultado), so a full appointment session simply disappears
// from availability and the join offer attaches to the "no times on this
// date" state. The Repotting Bench runs Mon–Fri, so the next Saturday after
// today is always a future day with zero sessions — no hardcoded date that
// drifts out of the calendar. The join POST is idempotent server-side, but
// runs share the live collection across workers, so the E2E asserts a
// positive terminal state ('success' after insert or 'duplicate' when the
// entry already exists); insert-vs-duplicate semantics are pinned by
// tests/features/workshops/waitlist.test.ts.
const NO_TIMES_TEXT = 'No times available on this day — try another date.';
const JOIN_FIRST_NAME = 'Ada';
const JOIN_EMAIL = 'waitlist-e2e@example.com';

function siteToday(): { year: number; month: number; day: number } {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .split('-')
    .map(Number);
  return { year, month, day };
}

function nextSaturday(): { year: number; month: number; day: number } {
  const today = siteToday();
  const cursor = new Date(Date.UTC(today.year, today.month - 1, today.day));
  do {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  } while (cursor.getUTCDay() !== 6);
  return { year: cursor.getUTCFullYear(), month: cursor.getUTCMonth() + 1, day: cursor.getUTCDate() };
}

async function openService(page: Page) {
  const pickDate = page.getByRole('group', { name: 'Pick a date' });
  // The island auto-loads today on mount; waiting for that response confirms
  // hydration before any day click can be handled.
  const slotsLoaded = page.waitForResponse(
    (response) => response.url().includes('/api/slots') && response.status() === 200,
    { timeout: 30_000 },
  );
  await page.goto('/services/the-repotting-bench');
  await expect(pickDate).toBeVisible({ timeout: 30_000 });
  await slotsLoaded;
  return pickDate;
}

async function openEmptyDay(page: Page) {
  const pickDate = await openService(page);

  const target = nextSaturday();
  const today = siteToday();
  const monthDelta = target.year * 12 + target.month - (today.year * 12 + today.month);
  for (let index = 0; index < monthDelta; index += 1) {
    await pickDate.getByRole('button', { name: 'Next month' }).click();
  }
  await pickDate.getByRole('button', { name: String(target.day), exact: true }).click();
}

test.describe('workshop waitlist', () => {
  test('a date with no times offers the waiting list and accepts a join', async ({ page }) => {
    await openEmptyDay(page);

    const card = page.getByTestId('waitlist-join');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(NO_TIMES_TEXT, { exact: true })).toBeVisible();
    await expect(card.getByText('Join the waiting list for this date.')).toBeVisible();

    await card.locator('#waitlist-first-name').fill(JOIN_FIRST_NAME);
    await card.locator('#waitlist-email').fill(JOIN_EMAIL);
    await card.getByRole('button', { name: 'Join waiting list' }).click();

    const status = card.getByTestId('waitlist-status');
    await expect(status).toBeVisible({ timeout: 30_000 });
    await expect(status).toHaveAttribute('data-waitlist-state', /success|duplicate/);
  });

  test('submitting without the required fields keeps the form open', async ({ page }) => {
    await openEmptyDay(page);

    const card = page.getByTestId('waitlist-join');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByRole('button', { name: 'Join waiting list' }).click();

    await expect(card.locator('#waitlist-first-name-error')).toBeVisible();
    await expect(card.locator('#waitlist-email-error')).toBeVisible();
    await expect(card.getByTestId('waitlist-status')).toHaveCount(0);
  });

  test('today never offers the waiting list', async ({ page }) => {
    await openService(page);

    // Same-day stays out of the waitlist fallback regardless of whether today
    // happens to have bookable times: the card is keyed to a future date.
    await expect(page.getByTestId('waitlist-join')).toHaveCount(0);
  });
});
