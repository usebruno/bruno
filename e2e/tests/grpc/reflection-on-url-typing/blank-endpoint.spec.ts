import { test, expect, waitForReadyPage, type ToastLog } from '../../../playwright';
import { buildGrpcCommonLocators, openCollection, typeGrpcUrl } from '../../../pages';

const COLLECTION_NAME = 'GrpcUrlTyping';
const SERVED_URL = 'grpc://localhost:50051';
const UNSERVED_URL = 'grpc://localhost:50052';
const WHITESPACE_URL = '   ';
const REFLECTION_DEBOUNCE_MS = 3000;
const REFLECTION_TIMEOUT_MS = REFLECTION_DEBOUNCE_MS + 30000;
const LOADED_FROM_REFLECTION = /^Loaded \d+ gRPC methods from reflection$/;

const reflectionToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => /gRPC methods/.test(message));

test.describe('grpc reflection on a blank endpoint', () => {
  test.setTimeout(120000);

  test('reflects on nothing until an endpoint is typed', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step('open the request, which starts without a url', async () => {
      await openCollection(page, COLLECTION_NAME);
      await locators.sidebar.request('SayHello').click();
      await expect(locators.tabs.activeRequestTab()).toContainText('SayHello', { timeout: 30000 });
    });

    await test.step('whitespace alone reflects on nothing', async () => {
      await typeGrpcUrl(page, WHITESPACE_URL);
      await page.waitForTimeout(REFLECTION_DEBOUNCE_MS * 2);

      expect(await reflectionToasts(toasts)).toStrictEqual([]);
      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('a refresh with no endpoint asks for one instead of reporting a failure', async () => {
      await locators.method.refresh().click();

      await expect(locators.toast.byMessage('Please enter a valid gRPC server URL')).toBeVisible();
      expect(await reflectionToasts(toasts)).toStrictEqual([]);
    });

    await test.step('typing an endpoint reflects as usual', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.toast.byMessage(LOADED_FROM_REFLECTION)).toBeVisible({ timeout: REFLECTION_TIMEOUT_MS });
      await expect(locators.method.dropdown()).toBeVisible();
    });

    await test.step('clearing the url drops the reflection its keystrokes queued', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);
      await typeGrpcUrl(page, '');
      await page.waitForTimeout(REFLECTION_DEBOUNCE_MS + 10000);

      expect(await reflectionToasts(toasts)).toStrictEqual([expect.stringMatching(LOADED_FROM_REFLECTION)]);
    });
  });
});
