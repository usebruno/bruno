import { expect, test } from '../../playwright';
import { buildPreferencesLocators, openSystemProxyPanel } from '../../pages';

// The System Proxy panel renders a "Last refreshed: <timestamp>" label that is
// produced by the `formatProxyTimestamp` util. The label is created only when the user
// explicitly clicks "Refresh" (a forced refresh), not on the initial auto-fetch.
//
// formatProxyTimestamp uses `toLocaleString('en-GB', { day: '2-digit', month: 'short',
// year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })` with the day
// period uppercased, e.g.
//   "15 Jul 2026, 04:30 PM"
const TIMESTAMP_REGEX = /^Last refreshed: \d{2} [A-Z][a-z]{2,3} \d{4}, \d{2}:\d{2} (AM|PM)$/;

test.describe('System Proxy - last refreshed timestamp', () => {
  test('does not show a timestamp before the user forces a refresh', async ({ page }) => {
    await openSystemProxyPanel(page);

    const systemProxyLocators = buildPreferencesLocators(page).systemProxy;

    await expect(systemProxyLocators.systemProxyLastRefreshedLabel()).not.toBeVisible();
  });

  test('shows a correctly formatted timestamp after clicking Refresh', async ({ page }) => {
    await openSystemProxyPanel(page);

    const systemProxyLocators = buildPreferencesLocators(page).systemProxy;
    await systemProxyLocators.systemProxyRefreshButton().click();

    await expect(systemProxyLocators.systemProxyLastRefreshedLabel()).toBeVisible();

    await expect(systemProxyLocators.systemProxyLastRefreshedLabel()).toHaveText(TIMESTAMP_REGEX);
  });

  test('updates the timestamp on a subsequent Refresh', async ({ page }) => {
    await openSystemProxyPanel(page);

    const systemProxyLocators = buildPreferencesLocators(page).systemProxy;
    const label = systemProxyLocators.systemProxyLastRefreshedLabel();
    // The timestamp is app state, so an earlier test on this worker can leave one on screen, and each
    // refresh sets a new one only when it resolves. Wait for every click's own value.
    const refreshedAt = () => label.evaluateAll((els) => Number(els[0]?.getAttribute('data-refreshed-at') ?? 0));

    const initialRefreshedAt = await refreshedAt();
    await systemProxyLocators.systemProxyRefreshButton().click();
    await expect.poll(refreshedAt).not.toBe(initialRefreshedAt);
    await expect(label).toHaveText(TIMESTAMP_REGEX);
    const firstRefreshedAt = await refreshedAt();

    await page.waitForTimeout(2000);

    await systemProxyLocators.systemProxyRefreshButton().click();
    await expect.poll(refreshedAt).not.toBe(firstRefreshedAt);
    await expect(label).toHaveText(TIMESTAMP_REGEX);
    const secondRefreshedAt = await refreshedAt();

    // the two refreshes should be more than 1 second apart
    expect(secondRefreshedAt - firstRefreshedAt).toBeGreaterThan(1000);
  });
});
