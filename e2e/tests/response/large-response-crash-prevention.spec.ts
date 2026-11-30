import { test, expect } from '../../playwright';
import {
  buildResponseLocators,
  closeAllCollections,
  createCollection,
  createRequest,
  openRequest,
  openRunnerResult,
  runCollection,
  sendRequest
} from '../../pages';
import { buildPreferencesLocators, setMaxPreviewSizePreference } from '../../pages/app-shell/preferences';

const MB = 1024 * 1024;
const largePayloadUrl = (bytes: number) => `http://localhost:8081/api/large-payload?size=${bytes}`;
test.describe('Large Response Crash/High Memory Usage Prevention', () => {
  test.afterEach(async ({ page }) => {
    await setMaxPreviewSizePreference(page, 10);
    await closeAllCollections(page);
  });

  test('Show warning for responses over the max preview size', async ({ page, createTmpDir }) => {
    const { largeResponseWarning } = buildResponseLocators(page);
    await createCollection(page, 'size-warning-test', await createTmpDir('size-warning-test'));
    await createRequest(page, 'large-response', 'size-warning-test', { url: largePayloadUrl(11 * MB) });
    await sendRequest(page, 200);

    await expect(largeResponseWarning.container()).toContainText('Large Response Warning');
    await expect(largeResponseWarning.container()).toContainText('This response exceeds your configured preview size limit.');
    await expect(largeResponseWarning.viewButton()).toBeEnabled();
    await expect(largeResponseWarning.downloadButton()).toBeEnabled();
    await expect(largeResponseWarning.copyButton()).toBeEnabled();
  });

  test('Raising the max preview size reveals the response', async ({ page, createTmpDir }) => {
    const response = buildResponseLocators(page);
    await setMaxPreviewSizePreference(page, 1);
    await createCollection(page, 'size-limit-test', await createTmpDir('size-limit-test'));
    await createRequest(page, 'large-response', 'size-limit-test', { url: largePayloadUrl(2 * MB) });
    await sendRequest(page, 200);
    await expect(response.largeResponseWarning.container()).toBeVisible();

    await setMaxPreviewSizePreference(page, 3);
    await openRequest(page, 'size-limit-test', 'large-response');

    await expect(response.largeResponseWarning.container()).toHaveCount(0);
    await expect(response.previewContainer()).toContainText('bruno large payload');
  });

  test('Raising the max preview size reveals a runner result without re-running', async ({ page, createTmpDir }) => {
    const response = buildResponseLocators(page);
    await setMaxPreviewSizePreference(page, 1);
    await createCollection(page, 'size-runner-test', await createTmpDir('size-runner-test'));
    await createRequest(page, 'large-response', 'size-runner-test', { url: largePayloadUrl(2 * MB) });
    await runCollection(page, 'size-runner-test');
    await openRunnerResult(page, 'large-response');
    await expect(response.largeResponseWarning.container()).toBeVisible();

    await setMaxPreviewSizePreference(page, 3);
    await openRunnerResult(page, 'large-response');

    await expect(response.largeResponseWarning.container()).toHaveCount(0);
    await expect(response.previewContainer()).toContainText('bruno large payload');
  });

  test('Preferences link opens the General preferences', async ({ page, createTmpDir }) => {
    const preferences = buildPreferencesLocators(page);
    const { largeResponseWarning } = buildResponseLocators(page);
    await setMaxPreviewSizePreference(page, 1);
    await createCollection(page, 'size-preferences-test', await createTmpDir('size-preferences-test'));
    await createRequest(page, 'large-response', 'size-preferences-test', { url: largePayloadUrl(2 * MB) });
    await sendRequest(page, 200);

    await largeResponseWarning.preferencesLink().click();

    await expect(preferences.openTab()).toBeVisible();
    await expect(preferences.general.maxPreviewSizeInput()).toHaveValue('1');
  });
});
