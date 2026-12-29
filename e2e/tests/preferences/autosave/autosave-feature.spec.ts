import { test, expect, Page, Locator } from '../../../playwright';
import {
  addEnvironmentVariable,
  buildCommonLocators,
  closeAllCollections,
  closeEnvironmentPanel,
  closePreferences,
  closeTab,
  createEnvironment,
  createRequestFromCurl,
  deleteAllGlobalEnvironments,
  fillRequestUrl,
  openEnvironmentConfigTab,
  openFolderSettings,
  openPreferences,
  openRequest,
  selectEnvironment,
  selectRequestPaneTab,
  selectfolderPaneTab,
  setAutoSave
} from '../../../pages';
import { fillRequestHeaderName, fillRequestHeaderValue } from '../../../pages/request/headers';

const COLLECTION_NAME = 'autosave-feature';

const waitForDraftAutosave = async (
  indicator: Locator,
  edit: () => Promise<void>,
  { timeout = 5000 } = {}
) => {
  await indicator.page().mouse.move(0, 0);
  // Autosave can finish before the draft indicator is observed, so a missed indicator is not a failure.
  const draftVisible = expect(indicator).toBeVisible().catch(() => undefined);
  await edit();
  await draftVisible;
  await expect(indicator).toBeHidden({ timeout });
};

const waitForActiveTabAutosave = async (
  page: Page,
  edit: () => Promise<void>,
  options?: { timeout?: number }
) => {
  const { tabs } = buildCommonLocators(page);
  await waitForDraftAutosave(tabs.draftIndicator(), edit, options);
};

const waitForRequestTabAutosave = async (
  page: Page,
  requestName: string,
  edit: () => Promise<void>,
  options?: { timeout?: number }
) => {
  const { tabs } = buildCommonLocators(page);
  await waitForDraftAutosave(tabs.requestTabDraftIndicator(requestName), edit, options);
};

const URL_PROTOCOLS = [
  {
    name: 'graphql-url',
    requestType: 'graphql' as const,
    updatedUrl: 'https://example.com/graphql-saved',
    expectedUrl: 'example.com/graphql-saved'
  },
  {
    name: 'grpc-url',
    requestType: 'grpc' as const,
    updatedUrl: 'localhost:50052',
    expectedUrl: 'localhost:50052'
  },
  {
    name: 'ws-url',
    requestType: 'ws' as const,
    updatedUrl: 'ws://localhost:8081/ws-saved',
    expectedUrl: 'localhost:8081/ws-saved'
  }
];

test.describe('Auto Save feature', () => {
  let hasGlobalEnv = false;

  test.beforeEach(async ({ pageWithUserData: page }, testInfo) => {
    const { tabs } = buildCommonLocators(page);
    // The first workspace tab replaces Preferences if it loads after Preferences is opened.
    await expect(tabs.activeRequestTab()).toBeVisible();
    if (!testInfo.title.startsWith('TC-1007:')) {
      await setAutoSave(page, { enabled: true, intervalMs: 1000 });
    }
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    if (hasGlobalEnv && !page.isClosed()) {
      await deleteAllGlobalEnvironments(page);
      hasGlobalEnv = false;
    }
  });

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

      await test.step('Auto Save checkbox is checked', async () => {
        await expect(checkbox).toBeChecked();
      });

      await test.step('uncheck Auto Save and assert', async () => {
        await checkbox.uncheck();
        await expect(checkbox).not.toBeChecked();
      });

      await test.step('restore Auto Save to checked', async () => {
        await checkbox.check();
        await expect(checkbox).toBeChecked();
      });

      await closePreferences(page);
    }
  );

  test(
    'TC-1008: Verify whether users are able to modify the time delay in ms',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { preferences, request } = buildCommonLocators(page);
      const requestName = 'interval-req';
      const intervalMs = 2000;

      await openPreferences(page);

      await test.step('set the delay', async () => {
        await preferences.general.autoSaveInterval().fill(String(intervalMs));
      });

      await test.step('delay field shows the new interval', async () => {
        await expect(preferences.general.autoSaveEnabled()).toBeChecked();
        await expect(preferences.general.autoSaveInterval()).toHaveValue(String(intervalMs));
      });

      await closePreferences(page);

      await openRequest(page, COLLECTION_NAME, requestName);
      await waitForRequestTabAutosave(
        page,
        requestName,
        async () => {
          await fillRequestUrl(page, '/autosave-interval', { replace: false });
        },
        { timeout: intervalMs + 2000 }
      );

      await closeTab(page, requestName);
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
      const { request } = buildCommonLocators(page);

      for (const protocol of URL_PROTOCOLS) {
        await openRequest(page, COLLECTION_NAME, protocol.name);
        await waitForRequestTabAutosave(page, protocol.name, async () => {
          await fillRequestUrl(page, protocol.updatedUrl, { replace: true });
        });

        await closeTab(page, protocol.name);
        await openRequest(page, COLLECTION_NAME, protocol.name);

        await test.step(`Verify ${protocol.requestType} URL was autosaved`, async () => {
          const urlLine = protocol.requestType === 'graphql'
            ? request.urlLine()
            : request.protocolUrlLine();
          await expect(urlLine).toContainText(protocol.expectedUrl);
        });
      }

      const curlName = 'curl-url';
      await createRequestFromCurl(page, curlName, 'curl https://example.com/from-curl', COLLECTION_NAME);
      await openRequest(page, COLLECTION_NAME, curlName);
      await waitForRequestTabAutosave(page, curlName, async () => {
        await fillRequestUrl(page, 'https://example.com/curl-saved', { replace: true });
      });
      await closeTab(page, curlName);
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
      const { request: { headers, queryParams }, table } = buildCommonLocators(page);
      const requestName = 'headers-params-req';

      await openRequest(page, COLLECTION_NAME, requestName);

      await selectRequestPaneTab(page, 'Headers');
      await waitForRequestTabAutosave(page, requestName, async () => {
        await test.step('create and update header', async () => {
          await fillRequestHeaderName(page, headers.addRow(), 'X-Autosave');
          await fillRequestHeaderValue(page, headers.requestRow('X-Autosave'), 'header-v1');
        });
      });

      await waitForRequestTabAutosave(page, requestName, async () => {
        await test.step('append to header value', async () => {
          await headers.valueCell(headers.requestRow('X-Autosave')).click();
          await page.keyboard.press('End');
          await page.keyboard.type('-updated');
        });
      });

      await selectRequestPaneTab(page, 'Params');
      const params = table('query-params-table');
      await waitForRequestTabAutosave(page, requestName, async () => {
        await test.step('create and update param', async () => {
          await params.rowNameInput(params.row(0)).fill('autosaveParam');
          await params.rowValueEditor(params.rowByName('autosaveParam')).click();
          await page.keyboard.type('param-v1');
        });
      });

      await waitForRequestTabAutosave(page, requestName, async () => {
        await test.step('append to param value', async () => {
          await params.rowValueEditor(params.rowByName('autosaveParam')).click();
          await page.keyboard.press('End');
          await page.keyboard.type('-updated');
        });
      });

      await closeTab(page, requestName);
      await openRequest(page, COLLECTION_NAME, requestName);

      await selectRequestPaneTab(page, 'Headers');
      await test.step('Headers persisted after autosave', async () => {
        await expect(headers.requestRow('X-Autosave')).toBeVisible();
        await expect(headers.cellText('X-Autosave', 'value')).toContainText('header-v1-updated');
      });

      await selectRequestPaneTab(page, 'Params');
      await test.step('Params persisted after autosave', async () => {
        await expect(queryParams.rowByName('autosaveParam')).toBeVisible();
        await expect(queryParams.valueByNameText('autosaveParam')).toContainText('param-v1-updated');
      });
    }
  );

  test(
    'TC-1013: Verify Auto save is working for Folder level settings',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { table } = buildCommonLocators(page);
      const folderName = 'api';

      await openFolderSettings(page, COLLECTION_NAME, folderName);
      await selectfolderPaneTab(page, 'headers');

      const folderHeaders = table('folder-headers');
      await waitForActiveTabAutosave(page, async () => {
        await test.step('add folder header', async () => {
          await fillRequestHeaderName(page, folderHeaders.row(0), 'X-Folder-Autosave');
          await fillRequestHeaderValue(page, folderHeaders.rowByName('X-Folder-Autosave'), 'folder-value');
        });
      });

      await closeTab(page, folderName);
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
    'TC-1014: Verify Auto save for Environment variables and Global variables configs (500 ms)',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { environment, sidebar } = buildCommonLocators(page);
      const globalEnv = 'global-autosave';

      await setAutoSave(page, { enabled: true, intervalMs: 500 });

      await sidebar.collection(COLLECTION_NAME).click();
      await selectEnvironment(page, 'local', 'collection');
      await openEnvironmentConfigTab(page, 'collection');
      await waitForActiveTabAutosave(page, async () => {
        await addEnvironmentVariable(page, { name: 'collectionHost', value: 'https://collection.example.com' });
      });
      await closeEnvironmentPanel(page, 'collection');

      await createEnvironment(page, globalEnv, 'global');
      hasGlobalEnv = true;
      await openEnvironmentConfigTab(page, 'global');
      await waitForActiveTabAutosave(page, async () => {
        await addEnvironmentVariable(page, { name: 'globalHost', value: 'https://global.example.com' });
      });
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
    }
  );
});
