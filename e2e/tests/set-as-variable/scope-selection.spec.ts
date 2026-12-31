import { test, expect, type Page } from '../../playwright';
import {
  buildCommonLocators,
  buildSetAsVariableLocators,
  closeAllOpenTabs,
  expandCollection,
  expandFolder,
  openFolderSettings,
  openSetAsVariablePopover,
  openSetAsVariablePopoverAtChar,
  selectfolderPaneTab,
  selectScriptSubTab,
  selectVariableScope,
  sendRequest,
  waitForCollectionMount
} from '../../pages';
import { openCollectionHeadersTab } from '../../pages/collection/settings-headers';

const collectionName = 'Set as variable scopes';
const folderName = 'api';
const collectionScopeLabels = ['Global Environment (global2)', 'Collection Environment (local)', 'Collection Variable'];

const scopeBadges = {
  global: 'Global',
  environment: 'Environment',
  collection: 'Collection',
  request: 'Request',
  folder: 'Folder'
} as const;

type Scope = keyof typeof scopeBadges;

const collectionScopes = ['global', 'environment', 'collection'] as const;
const requestScopes = [...collectionScopes, 'request'] as const;
const nestedRequestScopes = [...requestScopes, 'folder'] as const;

const expectScopeBadges = async (page: Page, scopes: readonly Scope[]) => {
  const form = buildSetAsVariableLocators(page);
  for (const scope of scopes) {
    await form.addToToggle().click();
    await expect(form.scopeOptions()).toHaveCount(scopes.length);
    await form.scopeOption(scope).click();
    await expect(form.scopeBadge()).toHaveText(scopeBadges[scope]);
    await expect(form.scopeList()).toBeHidden();
  }
  await form.cancelButton().click();
};

const openResponseVariablePopover = async (page: Page) => {
  const { response } = buildCommonLocators(page);
  const responseLine = response.codeLine('/path/abc123');
  await openSetAsVariablePopover(page, responseLine, 30);
};

test.describe('Set as variable scope selection', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await waitForCollectionMount(page, collectionName);
    await expandCollection(page, collectionName);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllOpenTabs(page);
  });

  test('TC-7703: shows the applicable Add to scopes in the request URL editor', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar, request, setAsVariable } = buildCommonLocators(page);
    const rootScopeLabels = [...collectionScopeLabels, 'Request Variable'];

    await test.step('Verify that a root request offers the named environments and variable scopes', async () => {
      await sidebar.request('Root Request').click();
      await openSetAsVariablePopover(page, request.urlLine(), 10);
      await setAsVariable.addToToggle().click();
      await expect(setAsVariable.scopeOptions()).toHaveText(rootScopeLabels);
      await setAsVariable.cancelButton().click();
    });

    await test.step('Verify that a nested request also offers the parent folder', async () => {
      await expandFolder(page, folderName);
      await sidebar.folderRequest(folderName, 'Nested Request').click();
      await openSetAsVariablePopover(page, request.urlLine(), 10);
      await setAsVariable.addToToggle().click();
      await expect(setAsVariable.scopeOptions()).toHaveText([...rootScopeLabels, `Parent Folder (${folderName})`]);
      await setAsVariable.cancelButton().click();
    });
  });

  test('TC-7704: shows the available response scopes and highlights the active scope', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar, setAsVariable } = buildCommonLocators(page);
    await sidebar.request('Root Request').click();
    await sendRequest(page, 200);
    await openResponseVariablePopover(page);

    await setAsVariable.addToToggle().click();
    await expect(setAsVariable.scopeOptions()).toHaveText(collectionScopeLabels);
    await expect(setAsVariable.scopeOption('global')).toHaveAttribute('aria-pressed', 'true');
    await expect(setAsVariable.scopeOption('environment')).toHaveAttribute('aria-pressed', 'false');
    await expect(setAsVariable.scopeOption('collection')).toHaveAttribute('aria-pressed', 'false');
    await setAsVariable.cancelButton().click();
  });

  test('TC-7705: defaults to Request in request editors and Global in the response', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar, request, setAsVariable } = buildCommonLocators(page);
    await sidebar.request('Root Request').click();
    await sendRequest(page, 200);

    await test.step('Verify that the URL editor defaults to Request', async () => {
      await openSetAsVariablePopover(page, request.urlLine(), 10);
      await expect(setAsVariable.scopeBadge()).toHaveText('Request');
      await setAsVariable.cancelButton().click();
    });

    await test.step('Verify that the post-response script editor defaults to Request', async () => {
      await selectScriptSubTab(page, 'post-response');
      // Character 16 is inside the fixture's abc123 string.
      await openSetAsVariablePopoverAtChar(page, 'post-response-script-editor', 16);
      await expect(setAsVariable.value()).toHaveText('abc123');
      await expect(setAsVariable.scopeBadge()).toHaveText('Request');
      await setAsVariable.cancelButton().click();
    });

    await test.step('The response defaults to the first enabled scope', async () => {
      await openResponseVariablePopover(page);
      await expect(setAsVariable.scopeBadge()).toHaveText('Global');
      await setAsVariable.addToToggle().click();
      await expect(setAsVariable.scopeOption('request')).toHaveCount(0);
      await setAsVariable.cancelButton().click();
    });
  });

  test('TC-7706: updates the badge for each scope at request, folder and collection level', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar, request, table } = buildCommonLocators(page);
    const folderHeaders = table('folder-headers');
    const collectionHeaders = table('collection-headers');
    const headerName = 'X-Scope';

    await test.step('Choose each scope from a nested request', async () => {
      await expandFolder(page, folderName);
      await sidebar.folderRequest(folderName, 'Nested Request').click();
      await openSetAsVariablePopover(page, request.urlLine(), 10);
      await expectScopeBadges(page, nestedRequestScopes);
    });

    await test.step('Choose each scope from a folder header value', async () => {
      await openFolderSettings(page, collectionName, folderName);
      await selectfolderPaneTab(page, 'headers');
      await openSetAsVariablePopover(page, folderHeaders.rowValueLine(folderHeaders.rowByName(headerName)));
      await expectScopeBadges(page, [...collectionScopes, 'folder']);
    });

    await test.step('Choose each scope from a collection header value', async () => {
      await openCollectionHeadersTab(page, collectionName);
      await openSetAsVariablePopover(page, collectionHeaders.rowValueLine(collectionHeaders.rowByName(headerName)));
      await expectScopeBadges(page, collectionScopes);
    });
  });

  test('TC-7707: shows Secret for environment scopes', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar, request, setAsVariable } = buildCommonLocators(page);
    await expandFolder(page, folderName);
    await sidebar.folderRequest(folderName, 'Nested Request').click();
    await openSetAsVariablePopover(page, request.urlLine(), 10);

    for (const scope of ['global', 'environment']) {
      await selectVariableScope(page, scope);
      await expect(setAsVariable.secretCheckbox()).toBeVisible();
    }

    for (const scope of ['collection', 'request', 'folder']) {
      await selectVariableScope(page, scope);
      await expect(setAsVariable.secretCheckbox()).toBeHidden();
    }
    await setAsVariable.cancelButton().click();
  });
});
