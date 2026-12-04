import { test, expect, Page, Locator } from '../../../playwright';
import {
  addEnvironmentVariable,
  buildCommonLocators,
  closeAllCollections,
  closeEnvironmentPanel,
  closePreferences,
  createEnvironment,
  createRequestFromCurl,
  deleteAllGlobalEnvironments,
  fillRequestHeaderName,
  fillRequestHeaderValue,
  fillRequestUrl,
  openEnvironmentConfigTab,
  openFolderSettings,
  openPreferences,
  openRequest,
  selectEnvironment,
  selectRequestPaneTab,
  selectfolderPaneTab
} from '../../../pages';

const COLLECTION_NAME = 'autosave-feature';

const waitForDraftAutosave = async (indicator: Locator, { timeout = 15000 } = {}) => {
  await indicator.page().mouse.move(0, 0);
  await expect(indicator).toBeVisible({ timeout: 5000 });
  await expect(indicator).toBeHidden({ timeout });
};

const waitForActiveTabAutosave = async (page: Page, options?: { timeout?: number }) => {
  const { tabs } = buildCommonLocators(page);
  await waitForDraftAutosave(tabs.draftIndicator(), options);
};

const waitForRequestTabAutosave = async (page: Page, requestName: string, options?: { timeout?: number }) => {
  const { tabs } = buildCommonLocators(page);
  await waitForDraftAutosave(tabs.requestTabDraftIndicator(requestName), options);
};

const URL_PROTOCOLS = [
  {
    name: 'graphql-url',
    requestType: 'graphql' as const,
    updatedUrl: 'https://example.com/graphql-saved'
  },
  {
    name: 'grpc-url',
    requestType: 'grpc' as const,
    updatedUrl: 'localhost:50052'
  },
  {
    name: 'ws-url',
    requestType: 'ws' as const,
    updatedUrl: 'ws://localhost:8081/ws-saved'
  }
];

test.describe('Auto Save feature', () => {
  test.describe.configure({ timeout: 120000 });

  test.afterAll(async ({ pageWithUserData: page }) => {
    if (!page.isClosed()) {
      await closeAllCollections(page);
    }
  });

  test(
    'TC-1007: Verify the auto save feature checkbox in Settings -> General',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { preferences } = buildCommonLocators(page);
      const checkbox = preferences.general.autoSaveEnabled();

      await openPreferences(page);

      const initiallyChecked = await test.step('note Auto Save checkbox state', async () => {
        await expect(checkbox).toBeVisible();
        return checkbox.isChecked();
      });

      await test.step('toggle the Auto Save checkbox', async () => {
        if (initiallyChecked) {
          await checkbox.uncheck();
        } else {
          await checkbox.check();
        }
      });

      await test.step('checkbox reflects the toggled state', async () => {
        if (initiallyChecked) {
          await expect(checkbox).not.toBeChecked();
        } else {
          await expect(checkbox).toBeChecked();
        }
      });

      await closePreferences(page);
    }
  );

  test(
    'TC-1008: Verify whether users are able to modify the time delay in ms',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { preferences, tabs, request } = buildCommonLocators(page);
      const requestName = 'interval-req';
      const intervalMs = 1000;

      await openPreferences(page);

      await test.step('enable Auto Save and set the delay', async () => {
        await preferences.general.autoSaveEnabled().check();
        await preferences.general.autoSaveInterval().fill(String(intervalMs));
      });

      await test.step('delay field shows the new interval', async () => {
        await expect(preferences.general.autoSaveEnabled()).toBeChecked();
        await expect(preferences.general.autoSaveInterval()).toHaveValue(String(intervalMs));
      });

      await closePreferences(page);

      await openRequest(page, COLLECTION_NAME, requestName);
      await fillRequestUrl(page, '/autosave-interval', { replace: false });
      await waitForRequestTabAutosave(page, requestName, { timeout: intervalMs + 8000 });

      await tabs.closeTab(requestName).click({ force: true });
      await openRequest(page, COLLECTION_NAME, requestName);

      await test.step('URL persisted after autosave with custom delay', async () => {
        await expect(request.urlLine()).toContainText('example.com/autosave-interval');
      });

      await openPreferences(page);

      await test.step('interval is still persisted after use', async () => {
        await expect(preferences.general.autoSaveInterval()).toHaveValue(String(intervalMs));
      });

      await closePreferences(page);
    }
  );

  test(
    'TC-1009: Verify the auto save feature works in requests URL for all type of Requests like - Http, gRPC, GraphQL, Websocket, from cURL',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { request, tabs } = buildCommonLocators(page);

      for (const protocol of URL_PROTOCOLS) {
        await openRequest(page, COLLECTION_NAME, protocol.name);
        await fillRequestUrl(page, protocol.updatedUrl, { replace: true });
        await waitForRequestTabAutosave(page, protocol.name);

        await tabs.closeTab(protocol.name).click({ force: true });
        await openRequest(page, COLLECTION_NAME, protocol.name);

        await test.step(`${protocol.requestType} URL was autosaved`, async () => {
          const urlLine = protocol.requestType === 'graphql'
            ? request.urlLine()
            : request.protocolUrlLine();
          await expect(urlLine).toContainText(
            protocol.updatedUrl.replace(/^https?:\/\//, '').replace(/^ws:\/\//, '')
          );
        });
      }

      const curlName = 'curl-url';
      await createRequestFromCurl(page, curlName, 'curl https://example.com/from-curl', COLLECTION_NAME);
      await openRequest(page, COLLECTION_NAME, curlName);
      await fillRequestUrl(page, 'https://example.com/curl-saved', { replace: true });
      await waitForRequestTabAutosave(page, curlName);
      await tabs.closeTab(curlName).click({ force: true });
      await openRequest(page, COLLECTION_NAME, curlName);

      await test.step('cURL-created request URL was autosaved', async () => {
        await expect(request.urlLine()).toContainText('example.com/curl-saved');
      });
    }
  );

  test(
    'TC-1010: Verify Auto save for Headers and params',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { request, tabs, table } = buildCommonLocators(page);
      const requestName = 'headers-params-req';
      const headers = request.headers;

      await openRequest(page, COLLECTION_NAME, requestName);

      await selectRequestPaneTab(page, 'Headers');
      await test.step('create and update header', async () => {
        await fillRequestHeaderName(page, headers.addRow(), 'X-Autosave');
        await fillRequestHeaderValue(page, headers.requestRow('X-Autosave'), 'header-v1');
      });
      await waitForRequestTabAutosave(page, requestName);

      await selectRequestPaneTab(page, 'Headers');
      await test.step('append to header value', async () => {
        await headers.valueCell(headers.requestRow('X-Autosave')).click();
        await page.keyboard.press('End');
        await page.keyboard.type('-updated');
      });
      await waitForRequestTabAutosave(page, requestName);

      await selectRequestPaneTab(page, 'Params');
      const params = table('query-params-table');
      await test.step('create and update param', async () => {
        await params.rowNameInput(params.row(0)).fill('autosaveParam');
        await params.rowValueEditor(params.rowByName('autosaveParam')).click();
        await page.keyboard.type('param-v1');
      });
      await waitForRequestTabAutosave(page, requestName);

      await selectRequestPaneTab(page, 'Params');
      await test.step('append to param value', async () => {
        await params.rowValueEditor(params.rowByName('autosaveParam')).click();
        await page.keyboard.press('End');
        await page.keyboard.type('-updated');
      });
      await waitForRequestTabAutosave(page, requestName);

      await tabs.closeTab(requestName).click({ force: true });
      await openRequest(page, COLLECTION_NAME, requestName);

      await selectRequestPaneTab(page, 'Headers');
      await test.step('Headers persisted after autosave', async () => {
        await expect(headers.requestRow('X-Autosave')).toBeVisible();
        await expect(headers.cellText('X-Autosave', 'value')).toContainText('header-v1-updated');
      });

      await selectRequestPaneTab(page, 'Params');
      await test.step('Params persisted after autosave', async () => {
        await expect(request.queryParams.rowByName('autosaveParam')).toBeVisible();
        await expect(request.queryParams.valueByNameText('autosaveParam')).toContainText('param-v1-updated');
      });
    }
  );

  test(
    'TC-1013: Verify Auto save is working for Folder level settings',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { tabs, table } = buildCommonLocators(page);
      const folderName = 'api';

      await openFolderSettings(page, COLLECTION_NAME, folderName);
      await selectfolderPaneTab(page, 'headers');

      const folderHeaders = table('folder-headers');
      await test.step('add folder header', async () => {
        await fillRequestHeaderName(page, folderHeaders.row(0), 'X-Folder-Autosave');
        await fillRequestHeaderValue(page, folderHeaders.rowByName('X-Folder-Autosave'), 'folder-value');
      });
      await waitForActiveTabAutosave(page);

      await tabs.closeTab(folderName).click({ force: true });
      await openFolderSettings(page, COLLECTION_NAME, folderName);
      await selectfolderPaneTab(page, 'headers');

      await test.step('folder header persisted via autosave', async () => {
        const persisted = table('folder-headers');
        await expect(persisted.rowByName('X-Folder-Autosave')).toBeVisible();
        await expect(persisted.rowValueEditor(persisted.rowByName('X-Folder-Autosave'))).toContainText('folder-value');
      });
    }
  );

  test(
    'TC-1014: Verify Auto save for Environment variables and Global variables configs (min. - 500 ms)',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { environment, sidebar } = buildCommonLocators(page);
      const globalEnv = 'global-autosave';

      await sidebar.collection(COLLECTION_NAME).click();
      await selectEnvironment(page, 'local', 'collection');
      await openEnvironmentConfigTab(page, 'collection');
      await addEnvironmentVariable(page, { name: 'collectionHost', value: 'https://collection.example.com' });
      await waitForActiveTabAutosave(page);
      await closeEnvironmentPanel(page, 'collection');

      await createEnvironment(page, globalEnv, 'global');
      await openEnvironmentConfigTab(page, 'global');
      await addEnvironmentVariable(page, { name: 'globalHost', value: 'https://global.example.com' });
      await waitForActiveTabAutosave(page);
      await closeEnvironmentPanel(page, 'global');

      await openEnvironmentConfigTab(page, 'collection');
      await test.step('collection environment variable persisted', async () => {
        await expect(environment.varRow('collectionHost')).toBeVisible();
        await expect(environment.varRowValueLine('collectionHost')).toContainText('https://collection.example.com');
      });

      await openEnvironmentConfigTab(page, 'global');
      await test.step('global environment variable persisted', async () => {
        await expect(environment.varRow('globalHost')).toBeVisible();
        await expect(environment.varRowValueLine('globalHost')).toContainText('https://global.example.com');
      });

      await closeEnvironmentPanel(page, 'global');
      await deleteAllGlobalEnvironments(page);
    }
  );
});
