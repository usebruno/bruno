import { test, expect } from '../../../playwright';
import path from 'path';
import { buildCommonLocators, closeAllCollections, importCollection, revealSecretRowValue } from '../../../pages';

test.describe('Collection Environment Import Tests', () => {
  test.afterAll(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-868: should import collection environment from file', { tag: '@sanity' }, async ({ page, createTmpDir, recordToasts }) => {
    const { environment } = buildCommonLocators(page);
    const collectionFile = path.join(__dirname, 'fixtures', 'collection.json');
    const envFile = path.join(__dirname, 'fixtures', 'collection-env.json');

    await importCollection(page, collectionFile, await createTmpDir('collection-env-import-test'), {
      expectedCollectionName: 'Environment Test Collection',
      sidebarTimeout: 10000
    });

    // Import collection environment
    await page.locator('[data-testid="environment-selector-trigger"]').click();
    await expect(page.locator('[data-testid="env-tab-collection"]')).toHaveClass(/active/);
    await page.locator('button[id="import-env"]').click();
    const importEnvModal = page.locator('[data-testid="import-environment-modal"]');
    await expect(importEnvModal).toBeVisible();
    await expect(environment.importModalTitle('collection')).toHaveText('Import environments');
    await expect(environment.importFileTrigger('collection')).toContainText('Supports both Bruno and Postman formats.');
    const toasts = await recordToasts(page);

    // Import environment file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByTestId('import-environment').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(envFile);

    await page.getByTestId('import-environment-modal-submit-btn').click();

    await expect.poll(toasts.messages).toContain('Environment imported successfully');

    // Wait for import to complete and environment settings modal to open
    await expect(page.locator('.current-environment')).toContainText('Test Collection Environment');

    const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
    await expect(envTab).toBeVisible();

    // Environment variables table uses react-virtuoso (virtual scroll),
    // so only visible rows are in the DOM. Verify first visible batch,
    // then scroll to reveal the rest.
    const envNameInputs = page.locator('input[name$=".name"]');
    await expect(envNameInputs.nth(0)).toHaveValue('host');
    await expect(envNameInputs.nth(1)).toHaveValue('userId');
    await expect(envNameInputs.nth(2)).toHaveValue('apiKey');
    await expect(environment.varRowValueLine('host')).toHaveText('https://jsonplaceholder.typicode.com');
    await expect(environment.varRowValueLine('userId')).toHaveText('1');
    await expect(environment.varRowValueLine('apiKey')).toHaveText('collection-api-key-12345');

    // Scroll the virtualized table to reveal remaining rows
    await page.locator('.table-container').evaluate((el) => el.scrollTop = el.scrollHeight);
    await page.waitForTimeout(500);

    await expect(page.locator('input[name$=".name"][value="postTitle"]')).toBeVisible();
    await expect(page.locator('input[name$=".name"][value="postBody"]')).toBeVisible();
    await expect(environment.varRowValueLine('postTitle')).toHaveText('Collection Environment Test Post');
    await expect(environment.varRowValueLine('postBody')).toHaveText(
      'This is a test post created using collection environment variables'
    );
    await expect(page.locator('input[name$=".name"][value="secretApiToken"]')).toHaveCount(0);
    await revealSecretRowValue(page, 'secretApiToken');
    await expect(page.getByTestId('env-var-row-secretApiToken')).toBeVisible();
    await expect(environment.varRowValueLine('secretApiToken')).toHaveText('collection-secret-token-67890');

    await envTab.hover();
    await envTab.getByTestId('request-tab-close-icon').click({ force: true });

    await page.locator('.collection-item-name').first().click();
    await expect(page.locator('#request-url .CodeMirror-line')).toContainText('{{host}}/posts/{{userId}}');
    await page.locator('[data-testid="send-arrow-icon"]').click();
    await page.locator('[data-testid="response-status-code"]').waitFor({ state: 'visible' });
    await expect(page.locator('[data-testid="response-status-code"]')).toContainText('200');

    // Verify the JSON response contains the interpolated userId
    const responsePane = page.locator('.response-pane');
    await expect(responsePane).toContainText('"userId": 1');

    // Test POST request
    await page.locator('.collection-item-name').nth(1).click();
    await expect(page.locator('#request-url .CodeMirror-line')).toContainText('{{host}}/posts');
    await page.locator('[data-testid="send-arrow-icon"]').click();
    await page.locator('[data-testid="response-status-code"]').waitFor({ state: 'visible' });
    await expect(page.locator('[data-testid="response-status-code"]')).toContainText('201');
  });
});
