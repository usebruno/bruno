import { test, expect, waitForReadyPage } from '../../../playwright';
import { buildGrpcCommonLocators, openCollection, selectGrpcMethod, typeGrpcUrl } from '../../../pages';

const COLLECTION_NAME = 'GrpcUrlTyping';
const SERVED_URL = 'grpc://localhost:50051';
const UNSERVED_URL = 'grpc://localhost:50052';
const REFLECTION_DEBOUNCE_MS = 3000;
const REFLECTION_TIMEOUT_MS = REFLECTION_DEBOUNCE_MS + 30000;
const UNREACHABLE = /No connection established/;

test.describe('grpc failures against an unreachable endpoint', () => {
  test.setTimeout(120000);

  test('reports what the server said, and keeps reflection out of the response', async ({ restartApp }) => {
    const page = await waitForReadyPage(await restartApp());
    const locators = buildGrpcCommonLocators(page);

    await test.step('reflect against the served url and pick a method', async () => {
      await openCollection(page, COLLECTION_NAME);
      await locators.sidebar.request('SayHello').click();
      await expect(locators.tabs.activeRequestTab()).toContainText('SayHello', { timeout: 30000 });

      await typeGrpcUrl(page, SERVED_URL);
      await expect(locators.toast.byMessage(/Loaded \d+ gRPC methods from reflection/)).toBeVisible({
        timeout: REFLECTION_TIMEOUT_MS
      });
      await selectGrpcMethod(page, 'SayHello');
    });

    await test.step('send to a port nothing listens on', async () => {
      await typeGrpcUrl(page, UNSERVED_URL);
      await locators.request.sendButton().click();

      await expect(locators.response.serverError()).toContainText(UNREACHABLE, { timeout: 30000 });
      await expect(locators.response.statusText()).toHaveText('UNAVAILABLE');
    });

    await test.step('the reflection failure is reported on its own, over the call that failed', async () => {
      await expect(locators.response.reflectionError()).toContainText(UNREACHABLE, {
        timeout: REFLECTION_TIMEOUT_MS
      });

      await expect(locators.response.serverError()).toContainText(UNREACHABLE);
      await expect(locators.response.statusText()).toHaveText('UNAVAILABLE');
    });

    // Reflection reads the methods of this url back from its cache, so it reports no toast of
    // its own — the card going is the only sign it succeeded
    await test.step('reflecting against the served url again clears it', async () => {
      await typeGrpcUrl(page, SERVED_URL);

      await expect(locators.response.reflectionError()).toBeHidden({ timeout: REFLECTION_TIMEOUT_MS });
      await expect(locators.response.serverError()).toContainText(UNREACHABLE);
    });
  });
});
