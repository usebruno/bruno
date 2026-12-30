import { test, expect, waitForReadyPage, type ToastLog } from '../../../playwright';
import { buildGrpcCommonLocators, openCollection, typeGrpcUrl } from '../../../pages';

const COLLECTION_NAME = 'GrpcUrlTyping';
const SERVED_URL = 'grpc://localhost:50051';
const INVALID_PORT_URL = 'grpc://localhost:99999';
const INVALID_PORT_MESSAGE = 'Invalid gRPC URL: port "99999" must be a number between 1 and 65535';
const REFLECTION_DEBOUNCE_MS = 3000;
const REFLECTION_TIMEOUT_MS = REFLECTION_DEBOUNCE_MS + 30000;

const reflectionToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => /gRPC/.test(message));

test.describe('grpc reflection on a url with an invalid port', () => {
  test.setTimeout(120000);

  test('reports the port and leaves nothing loading', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step('open the request, which starts without a url', async () => {
      await openCollection(page, COLLECTION_NAME);
      await locators.sidebar.request('SayHello').click();
      await expect(locators.tabs.activeRequestTab()).toContainText('SayHello', { timeout: 30000 });
    });

    await test.step('type a url whose port no server can listen on', async () => {
      await typeGrpcUrl(page, INVALID_PORT_URL);

      await expect(locators.toast.byMessage(INVALID_PORT_MESSAGE)).toBeVisible({ timeout: REFLECTION_TIMEOUT_MS });
    });

    await test.step('nothing reflects, spins, or retries', async () => {
      await page.waitForTimeout(REFLECTION_DEBOUNCE_MS * 3);

      expect(await reflectionToasts(toasts)).toStrictEqual([INVALID_PORT_MESSAGE]);
      await expect(locators.method.refresh()).not.toHaveClass(/animate-spin/);
      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('a refresh of the same url reports the port again, without reflecting', async () => {
      await locators.method.refresh().click();

      await expect(locators.toast.byMessage(INVALID_PORT_MESSAGE)).toHaveCount(1);
      await expect(locators.method.refresh()).not.toHaveClass(/animate-spin/);
    });

    await test.step('correcting the port reflects as usual', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.toast.byMessage(/Loaded \d+ gRPC methods from reflection/)).toBeVisible({
        timeout: REFLECTION_TIMEOUT_MS
      });
      await expect(locators.method.dropdown()).toBeVisible();
    });
  });
});
