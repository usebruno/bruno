import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  closeAllOpenTabs,
  maskedCharacters,
  openCollection,
  openCollectionSettings,
  openEnvironmentConfigTab,
  openFolderRequest,
  openFolderSettings,
  openRequest,
  openSetAsVariablePopoverForText,
  selectCollectionPaneTab,
  selectEnvironment,
  selectRequestPaneTab,
  selectVariableScope,
  selectfolderPaneTab,
  sendRequest
} from '../../../pages';

const COLLECTION = 'Save To Scope';
const FOLDER = 'orders';
const GLOBAL_ENVIRONMENT = 'global2';
const COLLECTION_ENVIRONMENT = 'local';

test.describe('Set as variable - save to scope', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await openCollection(page, COLLECTION);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllOpenTabs(page);
  });

  test('TC-7710: Verify saving selection to Global Environment', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable, toast, environment } = buildCommonLocators(page);

    await test.step('Open the request body with the global environment active', async () => {
      await openRequest(page, COLLECTION, 'global-variable', { persist: true });
      await selectEnvironment(page, GLOBAL_ENVIRONMENT, 'global');
      await selectRequestPaneTab(page, 'Body');
    });

    await test.step('Highlight "bar" in the request body and choose Set as variable', async () => {
      await openSetAsVariablePopoverForText(page, 'request-body-editor', 'bar');
      await expect(setAsVariable.popover()).toBeVisible();
      await expect(setAsVariable.value()).toHaveText('bar');
    });

    await test.step('Name it "globalbar" and add it to the Global Environment', async () => {
      await setAsVariable.nameInput().fill('globalbar');
      await selectVariableScope(page, 'global');
      await expect(setAsVariable.nameInput()).toHaveValue('globalbar');
      await expect(setAsVariable.scopeBadge()).toHaveText('Global');
    });

    await test.step('Set Variable saves it and the body references the variable', async () => {
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "globalbar" created')).toBeVisible();
      await expect(setAsVariable.popover()).toBeHidden();
      await expect(request.bodyVariableToken('globalbar', 'valid')).toBeVisible();
    });

    await test.step('The global environment lists globalbar = bar, enabled', async () => {
      await openEnvironmentConfigTab(page, 'global');
      await expect(environment.detailsTitle()).toHaveText(GLOBAL_ENVIRONMENT);
      await expect(environment.varRow('globalbar')).toBeVisible();
      await expect(environment.varRowValueLine('globalbar')).toHaveText('bar');
      await expect(environment.varRowEnabledCheckbox('globalbar')).toBeChecked();
    });
  });

  test('TC-7711: Verify saving selection to Global Environment as Secret', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable, toast, environment } = buildCommonLocators(page);

    await test.step('Open the request body with the global environment active', async () => {
      await openRequest(page, COLLECTION, 'global-secret', { persist: true });
      await selectEnvironment(page, GLOBAL_ENVIRONMENT, 'global');
      await selectRequestPaneTab(page, 'Body');
    });

    await test.step('Highlight "bar" in the request body and choose Set as variable', async () => {
      await openSetAsVariablePopoverForText(page, 'request-body-editor', 'bar');
      await expect(setAsVariable.popover()).toBeVisible();
    });

    await test.step('Name it "secretbar", keep the Global Environment and tick Secret', async () => {
      await setAsVariable.nameInput().fill('secretbar');
      await selectVariableScope(page, 'global');
      await setAsVariable.secretCheckbox().check();
      await expect(setAsVariable.secretCheckbox()).toBeChecked();
    });

    await test.step('Set Variable saves it and the body references the variable', async () => {
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "secretbar" created')).toBeVisible();
      await expect(request.bodyVariableToken('secretbar', 'valid')).toBeVisible();
    });

    await test.step('The global environment lists secretbar under Secrets, masked until revealed', async () => {
      await openEnvironmentConfigTab(page, 'global');
      await expect(environment.detailsTitle()).toHaveText(GLOBAL_ENVIRONMENT);
      await environment.secretsTab().click();
      await expect(environment.varRow('secretbar')).toBeVisible();
      await expect(maskedCharacters(environment.varRowValueEditor('secretbar'))).toHaveCount('bar'.length);

      await environment.varRowEyeToggle('secretbar').click();
      await expect(environment.varRowValueLine('secretbar')).toHaveText('bar');
    });
  });

  test('TC-7712: Verify saving selection to Collection Environment from response', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { response, setAsVariable, toast, environment } = buildCommonLocators(page);

    await test.step('Send the request with the collection environment active', async () => {
      await openRequest(page, COLLECTION, 'environment-variable', { persist: true });
      await selectEnvironment(page, COLLECTION_ENVIRONMENT, 'collection');
      await sendRequest(page, 200);
    });

    await test.step('Highlight "bar" in the response body and choose Set as variable', async () => {
      await openSetAsVariablePopoverForText(page, 'response-preview-container', 'bar');
      await expect(setAsVariable.popover()).toBeVisible();
      await expect(setAsVariable.value()).toHaveText('bar');
    });

    await test.step('Name it "localbar" and add it to the Collection Environment', async () => {
      await setAsVariable.nameInput().fill('localbar');
      await selectVariableScope(page, 'environment');
      await expect(setAsVariable.scopeBadge()).toHaveText('Environment');
    });

    await test.step('Set Variable saves it and leaves the response text unchanged', async () => {
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "localbar" created')).toBeVisible();
      await expect(setAsVariable.popover()).toBeHidden();
      await expect(response.previewContainerCodeMirror()).toContainText('"foo": "bar"');
    });

    await test.step('The collection environment lists localbar = bar', async () => {
      await openEnvironmentConfigTab(page, 'collection');
      await expect(environment.detailsTitle()).toHaveText(COLLECTION_ENVIRONMENT);
      await expect(environment.varRow('localbar')).toBeVisible();
      await expect(environment.varRowValueLine('localbar')).toHaveText('bar');
    });
  });

  test('TC-7713: Verify saving Collection Environment variable as Secret', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { setAsVariable, toast, environment } = buildCommonLocators(page);

    await test.step('Send the request with the collection environment active', async () => {
      await openRequest(page, COLLECTION, 'environment-secret', { persist: true });
      await selectEnvironment(page, COLLECTION_ENVIRONMENT, 'collection');
      await sendRequest(page, 200);
    });

    await test.step('Highlight the token value in the response and choose Set as variable', async () => {
      await openSetAsVariablePopoverForText(page, 'response-preview-container', 'abc123');
      await expect(setAsVariable.popover()).toBeVisible();
    });

    await test.step('Name it "token", add it to the Collection Environment as a secret and save', async () => {
      await setAsVariable.nameInput().fill('token');
      await selectVariableScope(page, 'environment');
      await setAsVariable.secretCheckbox().check();
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "token" created')).toBeVisible();
    });

    await test.step('The collection environment lists token as a secret, masked until revealed', async () => {
      await openEnvironmentConfigTab(page, 'collection');
      await expect(environment.detailsTitle()).toHaveText(COLLECTION_ENVIRONMENT);
      await environment.secretsTab().click();
      await expect(environment.varRow('token')).toBeVisible();
      await expect(maskedCharacters(environment.varRowValueEditor('token'))).toHaveCount('abc123'.length);

      await environment.varRowEyeToggle('token').click();
      await expect(environment.varRowValueLine('token')).toHaveText('abc123');
    });
  });

  test('TC-7714: Verify saving selection to Collection Variable', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable, toast, table } = buildCommonLocators(page);
    const preRequestVars = table('collection-vars-req');

    await test.step('Highlight "sdfhsbdgds" in the URL and choose Set as variable', async () => {
      await openRequest(page, COLLECTION, 'collection-variable', { persist: true });
      await openSetAsVariablePopoverForText(page, 'request-url', 'sdfhsbdgds');
      await expect(setAsVariable.popover()).toBeVisible();
    });

    await test.step('Name it "colll", add it to the Collection Variable scope and save', async () => {
      await setAsVariable.nameInput().fill('colll');
      await selectVariableScope(page, 'collection');
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "colll" created')).toBeVisible();
      await expect(request.urlLine()).toHaveText('https://example.com/{{colll}}');
    });

    await test.step('Collection settings list colll = sdfhsbdgds under Pre Request', async () => {
      await openCollectionSettings(page, COLLECTION);
      await selectCollectionPaneTab(page, 'vars');
      await expect(preRequestVars.rowByName('colll')).toBeVisible();
      await expect(preRequestVars.rowValueLine(preRequestVars.rowByName('colll'))).toHaveText('sdfhsbdgds');
    });
  });

  test('TC-7715: Verify saving selection to Request Variable', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable, toast, table, tabs } = buildCommonLocators(page);
    const preRequestVars = table('request-vars-req');

    await test.step('Highlight the base URL and choose Set as variable', async () => {
      await openRequest(page, COLLECTION, 'request-variable', { persist: true });
      await expect(request.varsCount()).toBeHidden();
      await openSetAsVariablePopoverForText(page, 'request-url', 'https://jsonplaceholder.typicode.com');
      await expect(setAsVariable.popover()).toBeVisible();
      await expect(setAsVariable.scopeBadge()).toHaveText('Request');
    });

    await test.step('Name it "baseUrl", add it to the Request Variable scope and save', async () => {
      await setAsVariable.nameInput().fill('baseUrl');
      await selectVariableScope(page, 'request');
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "baseUrl" created')).toBeVisible();
      await expect(request.urlLine()).toHaveText('{{baseUrl}}/posts');
      await expect(request.varsCount()).toHaveText('1');
      await expect(tabs.requestTabDraftIndicator('request-variable')).toBeHidden();
    });

    await test.step('The request Vars tab lists baseUrl under Pre Request with the selected value', async () => {
      await selectRequestPaneTab(page, 'Vars');
      await expect(preRequestVars.rowByName('baseUrl')).toBeVisible();
      await expect(preRequestVars.rowValueLine(preRequestVars.rowByName('baseUrl'))).toHaveText(
        'https://jsonplaceholder.typicode.com'
      );
    });
  });

  test('TC-7716: Verify saving selection to Folder Variable', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable, toast, table } = buildCommonLocators(page);
    const preRequestVars = table('folder-vars-req');

    await test.step('Highlight text in a request inside the folder and choose Set as variable', async () => {
      await openFolderRequest(page, COLLECTION, FOLDER, 'folder-variable');
      await openSetAsVariablePopoverForText(page, 'request-url', 'pending');
      await setAsVariable.addToToggle().click();
      await expect(setAsVariable.scopeOption('folder')).toHaveText(`Parent Folder (${FOLDER})`);
    });

    await test.step('Name it "folderVar", add it to the Folder Variable scope and save', async () => {
      await setAsVariable.nameInput().fill('folderVar');
      await setAsVariable.scopeOption('folder').click();
      await setAsVariable.saveButton().click();
      await expect(toast.byMessage('Variable "folderVar" created')).toBeVisible();
      await expect(request.urlLine()).toHaveText('https://example.com/orders/{{folderVar}}');
    });

    await test.step('Folder settings list folderVar with the selected value', async () => {
      await openFolderSettings(page, COLLECTION, FOLDER);
      await selectfolderPaneTab(page, 'vars');
      await expect(preRequestVars.rowByName('folderVar')).toBeVisible();
      await expect(preRequestVars.rowValueLine(preRequestVars.rowByName('folderVar'))).toHaveText('pending');
    });
  });
});
