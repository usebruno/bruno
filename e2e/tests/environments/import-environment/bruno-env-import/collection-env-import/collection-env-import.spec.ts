import { test, expect } from '../../../../../playwright';
import path from 'path';
import fs from 'fs';
import { buildCommonLocators } from '../../../../../pages';

test.describe.serial('Collection Environment Import Tests', () => {
  test('TC-872: should import single collection environment', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const singleEnvFile = path.join(__dirname, '../../../fixtures/environment-exports/local.json');
    const collectionPath = path.join(__dirname, 'fixtures/collection');
    const environmentsPath = path.join(collectionPath, 'environments');

    await test.step('Clean up existing environments and open collection', async () => {
      // Clean up any existing environments folder before test
      if (fs.existsSync(environmentsPath)) {
        fs.rmSync(environmentsPath, { recursive: true, force: true });
      }

      // Open the collection from sidebar
      await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Import Test Collection' }).click();
    });

    await test.step('Navigate to collection environment import', async () => {
      // Open environment import
      await page.getByTestId('environment-selector-trigger').hover();
      await page.getByTestId('environment-selector-trigger').click();
      await page.getByTestId('env-tab-collection').click();
      await expect(page.getByTestId('env-tab-collection')).toHaveClass(/active/);
      await page.getByText('Import', { exact: true }).click();

      // Verify import modal opens
      const importModal = page.locator('[data-testid="import-environment-modal"]');
      await expect(importModal).toBeVisible();
      await expect(locators.environment.importModalTitle('collection')).toHaveText('Import environments');
      await expect(locators.environment.importFileTrigger('collection')).toContainText('Supports both Bruno and Postman formats.');
    });

    await test.step('Import environment file', async () => {
      // Import environment file
      const fileChooserPromise = page.waitForEvent('filechooser');
      await page.getByTestId('import-environment').click();
      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(singleEnvFile);
      await page.getByTestId('import-environment-modal-submit-btn').click();
    });

    await test.step('Verify imported environment and variables', async () => {
      const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
      await expect(envTab).toBeVisible();

      await expect(locators.environment.sidebarListItemExact('collection', 'local')).toBeVisible();
      await expect(locators.environment.varRowValueLine('host')).toHaveText('http://localhost:3000');
      const hostDesc = locators.environment.varRowDescriptionEditor('host');
      await expect(hostDesc.locator('.CodeMirror-line').first()).toHaveText('Single-line host desc');

      await page.getByTestId('responsive-tab-secrets').click();
      await expect(locators.environment.varRowValueCell('secretToken')).toBeVisible();

      const secretDesc = locators.environment.varRowDescriptionEditor('secretToken');
      await expect(secretDesc.locator('.CodeMirror-line').nth(0)).toHaveText('Secret line one');
      await expect(secretDesc.locator('.CodeMirror-line').nth(1)).toHaveText('Secret line two');

      await envTab.hover();
      await envTab.getByTestId('request-tab-close-icon').click({ force: true });
    });

    await test.step('Clean up after test', async () => {
      // Clean up any existing environments folder before test
      if (fs.existsSync(environmentsPath)) {
        fs.rmSync(environmentsPath, { recursive: true, force: true });
      }
    });
  });

  test('should import multiple collection environments', async ({ pageWithUserData: page }) => {
    const multiEnvFile = path.join(__dirname, '../../../fixtures/environment-exports/bruno-collection-environments.json');
    const collectionPath = path.join(__dirname, 'fixtures/collection');
    const environmentsPath = path.join(collectionPath, 'environments');

    await test.step('Clean up existing environments and open collection', async () => {
      // Clean up any existing environments folder before test
      if (fs.existsSync(environmentsPath)) {
        fs.rmSync(environmentsPath, { recursive: true, force: true });
      }

      // Open the collection from sidebar
      await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Import Test Collection' }).click();
    });

    await test.step('Navigate to collection environment import', async () => {
      // Open environment import

      await page.getByTestId('environment-selector-trigger').hover();
      await page.getByTestId('environment-selector-trigger').click();

      await page.getByTestId('env-tab-collection').click();
      await expect(page.getByTestId('env-tab-collection')).toHaveClass(/active/);
      await page.getByText('Import', { exact: true }).click();

      // Verify import modal opens
      const importModal = page.locator('[data-testid="import-environment-modal"]');
      await expect(importModal).toBeVisible();
    });

    await test.step('Import multiple environments file', async () => {
      // Import environment file
      const fileChooserPromise = page.waitForEvent('filechooser');
      await page.getByTestId('import-environment').click();
      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles(multiEnvFile);
      await page.getByTestId('import-environment-modal-submit-btn').click();

      const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
      await expect(envTab).toBeVisible();
    });

    await test.step('Verify both environments are available in selector', async () => {
      await page.waitForTimeout(500);

      await page.getByTestId('environment-selector-trigger').hover();
      await page.getByTestId('environment-selector-trigger').click();

      await page.waitForTimeout(300);
      await expect(page.locator('.dropdown-item').filter({ hasText: /^local$/ })).toBeVisible({ timeout: 10000 });
      await expect(page.locator('.dropdown-item').filter({ hasText: /^prod$/ })).toBeVisible({ timeout: 10000 });
    });

    await test.step('Test switching to prod environment and verify variables', async () => {
      // Test switching to prod environment
      await page.locator('.dropdown-item').filter({ hasText: 'prod' }).click();
      await expect(page.locator('.current-environment')).toContainText('prod');

      // Verify prod environment variables by opening settings again
      await page.getByTestId('environment-selector-trigger').hover();
      await page.getByTestId('environment-selector-trigger').click();
      await page.getByText('Configure', { exact: true }).click();

      const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
      await expect(envTab).toBeVisible();

      // Verify prod environment variables
      const locators = buildCommonLocators(page);
      await locators.environment.settingsListItem('prod').click();

      await expect(locators.environment.varRowValueCell('host')).toBeVisible();

      // secretToken was imported as a secret, so it lives on the Secrets tab, not Variables.
      await page.getByTestId('responsive-tab-secrets').click();
      await expect(locators.environment.varRowValueCell('secretToken')).toBeVisible();

      await envTab.hover();
      await envTab.getByTestId('request-tab-close-icon').click({ force: true });
    });

    await test.step('Clean up after test', async () => {
      // Clean up any existing environments folder before test
      if (fs.existsSync(environmentsPath)) {
        fs.rmSync(environmentsPath, { recursive: true, force: true });
      }
    });
  });
});
