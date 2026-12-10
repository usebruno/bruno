import { test, expect, waitForReadyPage } from '../../../playwright';
import { buildGrpcCommonLocators, typeGrpcUrl } from '../../../pages';
import {
  LOADED_FROM_REFLECTION,
  REFLECTION_DEBOUNCE_MS,
  REFLECTION_TIMEOUT_MS,
  SERVED_URL,
  UNSERVED_URL,
  noEndpointToasts,
  openBlankGrpcRequest,
  reflectionToasts
} from './helpers';

const WHITESPACE_ONLY = '   ';
// A reflection that never fires has nothing to await: outlast the debounce, then look.
const DEBOUNCE_SETTLE_MS = REFLECTION_DEBOUNCE_MS * 2;
// Long enough for a queued reflection on an unserved url to have surfaced its failure.
const UNSERVED_SETTLE_MS = REFLECTION_DEBOUNCE_MS + 10000;

test.describe('grpc reflection on a blank endpoint', () => {
  test.setTimeout(120000);

  test('reflects on nothing until an endpoint is typed', async ({ restartApp, recordToasts }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);
    const toasts = await recordToasts(page);

    await openBlankGrpcRequest(page);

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

    await test.step('clearing the url drops the reflection its keystrokes queued', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);
      await typeGrpcUrl(page, '');
      await page.waitForTimeout(UNSERVED_SETTLE_MS);

      expect(await reflectionToasts(toasts)).toStrictEqual([expect.stringMatching(LOADED_FROM_REFLECTION)]);
    });

    await test.step('a refresh with the url cleared drops the methods the old endpoint left behind', async () => {
      await locators.method.refresh().click();

      await expect.poll(async () => (await noEndpointToasts(toasts)).length).toBe(3);
      await expect(locators.method.dropdown()).toBeHidden();
    });
  });
});
