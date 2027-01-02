import { test, expect, waitForReadyPage, type ToastLog } from '../../../playwright';
import { buildGrpcCommonLocators, openRequest, typeGrpcUrl } from '../../../pages';

const COLLECTION_NAME = 'GrpcUrlTyping';
const REQUEST_NAME = 'SayHello';
const SERVED_URL = 'grpc://localhost:50051';
const UNSERVED_URL = 'grpc://localhost:50052';
const WHITESPACE_ONLY = '   ';
/** Mirrors REFLECTION_DEBOUNCE_MS in useReflectionManagement, keep in sync. */
const REFLECTION_DEBOUNCE_MS = 3000;
const REFLECTION_TIMEOUT_MS = REFLECTION_DEBOUNCE_MS + 30000;
const LOADED_FROM_REFLECTION = /^Loaded \d+ gRPC methods from reflection$/;
const FAILED_TO_LOAD = /^Failed to load gRPC methods: /;
/** Mirrors NO_ENDPOINT_MESSAGE in GrpcQueryUrl, keep in sync. */
const NO_ENDPOINT = 'Please enter a valid gRPC server URL';
// A reflection that never fires has nothing to await: outlast the debounce, then look.
const DEBOUNCE_SETTLE_MS = REFLECTION_DEBOUNCE_MS * 2;
// Long enough for a queued reflection on an unserved url to have surfaced its failure.
const UNSERVED_SETTLE_MS = REFLECTION_DEBOUNCE_MS + 10000;

const reflectionToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => /gRPC methods/.test(message));

const noEndpointToasts = async (toasts: ToastLog) =>
  (await toasts.messages()).filter((message) => message === NO_ENDPOINT);

test.describe('grpc reflection on url typing', () => {
  test.setTimeout(120000);

  test('types a url and reflects once, without a follow-up failure', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step(`open ${REQUEST_NAME}`, async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await expect(locators.tabs.activeRequestTab()).toContainText(REQUEST_NAME, { timeout: 30000 });
    });

    await test.step('type the url and let the reflection debounce elapse', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.toast.byMessage(LOADED_FROM_REFLECTION)).toBeVisible({
        timeout: REFLECTION_TIMEOUT_MS
      });
    });

    await test.step('the dropdown is filled with the served methods', async () => {
      await expect(locators.method.dropdownTrigger()).toContainText('HelloService/SayHello');
      await locators.method.dropdown().click();
      await expect(locators.method.item('SayHello')).toBeVisible();
      await page.keyboard.press('Escape');
    });

    await test.step('a url nothing serves drops the methods of the one that did', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);

      await expect(locators.toast.byMessage(FAILED_TO_LOAD)).toBeVisible({
        timeout: REFLECTION_TIMEOUT_MS
      });
      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('reflection toasts show one success, then one failure', async () => {
      expect(await reflectionToasts(toasts)).toStrictEqual([
        expect.stringMatching(LOADED_FROM_REFLECTION),
        expect.stringMatching(FAILED_TO_LOAD)
      ]);
    });
  });

  test('a refresh of a freshly typed url drops the methods of the previous one', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step(`open ${REQUEST_NAME}`, async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await expect(locators.tabs.activeRequestTab()).toContainText(REQUEST_NAME, { timeout: 30000 });
    });

    await test.step('load the methods the served url offers', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.toast.byMessage(LOADED_FROM_REFLECTION)).toBeVisible({
        timeout: REFLECTION_TIMEOUT_MS
      });
      await expect(locators.method.dropdown()).toBeVisible();
    });

    await test.step('point the request elsewhere and refresh before the debounce elapses', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);
      await locators.method.refresh().click();

      await expect(locators.toast.byMessage(FAILED_TO_LOAD)).toBeVisible({ timeout: 30000 });
      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('reflection toasts show one success, then one failure', async () => {
      expect(await reflectionToasts(toasts)).toStrictEqual([
        expect.stringMatching(LOADED_FROM_REFLECTION),
        expect.stringMatching(FAILED_TO_LOAD)
      ]);
    });
  });

  test('reflects on nothing until an endpoint is typed', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step(`open ${REQUEST_NAME}`, async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await expect(locators.tabs.activeRequestTab()).toContainText(REQUEST_NAME, { timeout: 30000 });
    });

    await test.step('a refresh before anything is typed asks for an endpoint', async () => {
      await locators.method.refresh().click();

      await expect.poll(async () => (await noEndpointToasts(toasts)).length).toBe(1);
      expect(await reflectionToasts(toasts)).toStrictEqual([]);
    });

    await test.step('whitespace alone reflects on nothing', async () => {
      await typeGrpcUrl(page, WHITESPACE_ONLY);
      await page.waitForTimeout(DEBOUNCE_SETTLE_MS);

      expect(await reflectionToasts(toasts)).toStrictEqual([]);
      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('a refresh with whitespace for an endpoint asks for a real one', async () => {
      await locators.method.refresh().click();

      await expect.poll(async () => (await noEndpointToasts(toasts)).length).toBe(2);
      expect(await reflectionToasts(toasts)).toStrictEqual([]);
    });

    await test.step('typing an endpoint reflects as usual', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.toast.byMessage(LOADED_FROM_REFLECTION)).toBeVisible({ timeout: REFLECTION_TIMEOUT_MS });
      await expect(locators.method.dropdown()).toBeVisible();
    });

    await test.step('clearing the url drops the methods the old endpoint left behind', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);
      await typeGrpcUrl(page, '');

      await expect(locators.method.dropdown()).toBeHidden();
    });

    await test.step('the reflection the cleared keystrokes queued never fires', async () => {
      await page.waitForTimeout(UNSERVED_SETTLE_MS);

      expect(await reflectionToasts(toasts)).toStrictEqual([expect.stringMatching(LOADED_FROM_REFLECTION)]);
    });

    await test.step('a refresh with the url cleared asks for an endpoint and brings nothing back', async () => {
      await locators.method.refresh().click();

      await expect.poll(async () => (await noEndpointToasts(toasts)).length).toBe(3);
      await expect(locators.method.dropdown()).toBeHidden();
    });
  });
});
