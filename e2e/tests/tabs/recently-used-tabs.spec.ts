import { expect, test } from '../../playwright';
import {
  buildCommonLocators,
  buildRequestLocators,
  closeAllCollections,
  closePreferences,
  openCollection,
  openCollectionFromPath,
  openPreferences,
  openRequest,
  selectPreferencesTab,
  switchToOpenTab,
  waitForCollectionMount
} from '../../pages';

test('opt-in Ctrl+Tab cycles by recency and commits when Ctrl is released', async ({ page, electronApp, collectionFixturePath }) => {
  const name = 'tab-menu-collection';
  const { tabs, preferences } = buildCommonLocators(page);
  const keybindings = preferences.keybindings;
  await openCollectionFromPath(page, electronApp, collectionFixturePath!);
  await waitForCollectionMount(page, name);
  await openCollection(page, name);
  for (const request of ['req-1', 'req-2', 'req-3']) {
    await openRequest(page, name, request, { persist: true });
  }

  await page.keyboard.press('Control+Tab');
  await expect(tabs.tabByName('req-3')).toHaveClass(/active/);

  await openPreferences(page);
  await selectPreferencesTab(page, 'General');
  const option = keybindings.recentTabsToggle();
  await expect(option).toHaveCount(0);
  await selectPreferencesTab(page, 'Keybindings');
  const forwardRow = keybindings.recentTabsRow('Forward');
  const backwardRow = keybindings.recentTabsRow('Backward');
  await expect(forwardRow).toHaveAttribute('aria-disabled', 'true');
  await expect(backwardRow).toHaveCSS('opacity', '0.45');
  const info = keybindings.recentTabsInfo();
  await info.focus();
  await expect(keybindings.tooltip()).toContainText('active collection');
  await expect(keybindings.tooltip()).toHaveCSS('white-space', 'normal');
  const tooltipBounds = await keybindings.tooltip().boundingBox();
  expect(tooltipBounds!.width).toBeLessThanOrEqual(352);
  await info.press('Escape');
  await expect(keybindings.tooltip()).not.toBeVisible();
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(forwardRow).toHaveAttribute('aria-disabled', 'false');
  await expect(backwardRow).toHaveCSS('opacity', '1');

  // Enabled navigation shortcuts cannot silently override another command.
  await keybindings.row('closeTab').click();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+Tab');
  await expect(keybindings.tooltip()).toContainText('already in use');
  await page.keyboard.press('Escape');
  await closePreferences(page);
  // Reopening verifies the form reads the saved preference rather than stale checkbox state.
  await openPreferences(page);
  await selectPreferencesTab(page, 'Keybindings');
  await expect(option).toBeChecked();
  await closePreferences(page);

  for (const request of ['req-2', 'req-3', 'req-1']) await switchToOpenTab(page, request);
  // Verify the shortcut works even while a request editor owns keyboard focus.
  await buildRequestLocators(page).urlTextarea().focus();
  await page.keyboard.down('Control');
  try {
    await page.keyboard.press('Tab');
    await expect(tabs.tabByName('req-3')).toHaveClass(/active/);
    await page.keyboard.press('Tab');
    await expect(tabs.tabByName('req-2')).toHaveClass(/active/);
    await page.keyboard.press('Shift+Tab');
    await expect(tabs.tabByName('req-3')).toHaveClass(/active/);
  } finally {
    await page.keyboard.up('Control');
  }
  await page.keyboard.press('Control+Tab');
  await expect(tabs.tabByName('req-1')).toHaveClass(/active/);
  await openPreferences(page);
  await selectPreferencesTab(page, 'Keybindings');
  await option.uncheck();
  await expect(forwardRow).toHaveCSS('opacity', '0.45');
  // Existing custom bindings must be preserved when the feature is enabled later.
  await keybindings.row('closeTab').click();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+Tab');
  await expect(keybindings.input('closeTab')).not.toHaveClass(/shortcut-input--editing/);
  await option.click();
  await expect(option).not.toBeChecked();
  await expect(page.getByText('Ctrl+Tab or Ctrl+Shift+Tab is already assigned. Change that keybinding before enabling recently used tabs.')).toBeVisible();
  await keybindings.row('closeTab').hover();
  await keybindings.resetButton('closeTab').click();
  await closePreferences(page);
  await switchToOpenTab(page, 'req-1');
  await page.keyboard.press('Control+Tab');
  await expect(tabs.tabByName('req-1')).toHaveClass(/active/);
  await closeAllCollections(page);
});
