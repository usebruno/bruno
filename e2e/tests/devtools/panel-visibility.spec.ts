import { test, expect } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { openDevTools } from '../../pages/app-shell/devtools';

test.describe('DevTools panel visibility', () => {
  test(
    'TC-677: Verify Dev tools panel visibility in Bruno UI',
    { tag: '@sanity' },
    async ({ newPage }) => {
      const { devtools } = buildCommonLocators(newPage);

      await test.step('Verify that the Dev Tools CTA is visible in the status bar', async () => {
        await expect(devtools.trigger()).toBeVisible();
        await expect(devtools.trigger()).toContainText('Dev Tools');
      });

      await openDevTools(newPage);

      await test.step('Verify that the panel opens with Console, Network, Performance, and Terminal tabs', async () => {
        await expect(devtools.consoleTab()).toBeVisible();
        await expect(devtools.networkTab()).toBeVisible();
        await expect(devtools.performanceTab()).toBeVisible();
        await expect(devtools.terminalTab()).toBeVisible();

        // Snapshot restore defaults activeTab to Terminal.
        await expect(devtools.terminalTab()).toHaveClass(/active/);
        await expect(devtools.terminalSessionsHeader()).toBeVisible();
        await expect(devtools.newTerminalSession()).toBeVisible();
      });

      await test.step('Verify that each tab is accessible', async () => {
        await devtools.consoleTab().click();
        await expect(devtools.consoleTab()).toHaveClass(/active/);
        await expect(devtools.filterDropdown()).toBeVisible();

        await devtools.networkTab().click();
        await expect(devtools.networkTab()).toHaveClass(/active/);
        await expect(devtools.networkEmptyMessage()).toBeVisible();

        await devtools.performanceTab().click();
        await expect(devtools.performanceTab()).toHaveClass(/active/);
        await expect(devtools.systemResources()).toBeVisible();

        await devtools.terminalTab().click();
        await expect(devtools.terminalTab()).toHaveClass(/active/);
      });
    }
  );
});
