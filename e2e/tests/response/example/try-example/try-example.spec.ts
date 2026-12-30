import { test, expect } from '../../../../playwright';
import {
  buildCommonLocators,
  closeEnvironmentPanel,
  expectResponseContains,
  openCollection,
  openEnvironmentConfigTab,
  openExampleFromSidebar,
  openRequest,
  saveTransientViaModal,
  selectEnvironment,
  setEnvironmentSecrets,
  sendRequestAndSaveResponseExample
} from '../../../../pages';

const COLLECTION = 'try-example-yml';
const REQUEST = 'try-example';
const EXAMPLE = 'Try Me';
const ENVIRONMENT = 'Local';
const API_TOKEN = 'secret-token-123';
const SAVED_REQUEST = 'Tried Example';
const EXAMPLE_URL = 'http://localhost:8081/api/echo/anything/try?version={{apiVersion}}';

test.describe('Try Response Example', () => {
  test('should open the example as an unsaved transient request, send it and save it without an edit', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);

    await test.step('Give the secret a value and select the environment', async () => {
      await openCollection(page, COLLECTION);
      await openEnvironmentConfigTab(page);
      await setEnvironmentSecrets(page, ENVIRONMENT, { apiToken: API_TOKEN });
      // open the request before closing the environment tab so a tab with the selector stays active
      await openRequest(page, COLLECTION, REQUEST);
      await closeEnvironmentPanel(page);
      await selectEnvironment(page, ENVIRONMENT);
    });

    await test.step('Save a response example on the request', async () => {
      await sendRequestAndSaveResponseExample(page, REQUEST, EXAMPLE);
    });

    await test.step('Open the saved example', async () => {
      await openExampleFromSidebar(page, REQUEST, EXAMPLE);
      await expect(locators.responseExample.title()).toHaveText(`${REQUEST} / ${EXAMPLE}`);
    });

    await test.step('Click Try and verify a transient request tab is focused', async () => {
      await locators.responseExample.tryButton().click();
      await expect(locators.tabs.activeRequestTab()).toContainText('Untitled');
      await expect(locators.request.urlInput()).toContainText(EXAMPLE_URL);
    });

    await test.step('Verify the transient request opens with unsaved changes', async () => {
      await expect(locators.tabs.activeTabDirty()).toBeVisible();
    });

    await test.step('Verify the example tab stays open', async () => {
      await expect(locators.tabs.requestTab(EXAMPLE)).toBeVisible();
    });

    await test.step('Verify the request was sent with interpolated param and header', async () => {
      await expect(locators.response.statusCode()).toContainText('200');
      await expectResponseContains(page, ['"version": "v1"', `"x-api-token": "${API_TOKEN}"`]);
    });

    await test.step('Verify the transient request is not in the sidebar', async () => {
      await expect(locators.sidebar.request('Untitled')).toHaveCount(0);
    });

    await test.step('Verify closing the unedited tab asks about unsaved changes', async () => {
      await locators.tabs.activeRequestTab().hover();
      await locators.tabs.closeTabIcon(locators.tabs.activeRequestTab()).click();
      await expect(locators.unsavedChangesModal.root()).toBeVisible();
      await locators.unsavedChangesModal.button('Cancel').click();
      await expect(locators.unsavedChangesModal.root()).toBeHidden();
      await expect(locators.tabs.activeRequestTab()).toContainText('Untitled');
    });

    await test.step('Verify the save shortcut opens the save dialog without an edit', async () => {
      const { transientSaveModal } = locators.fileMode;
      await page.keyboard.press('ControlOrMeta+s');
      await expect(transientSaveModal.card()).toBeVisible();
      await transientSaveModal.card().getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(transientSaveModal.card()).toBeHidden();
    });

    await test.step('Save the request from the save icon without editing it', async () => {
      await locators.saveButton().click();
      await saveTransientViaModal(page, SAVED_REQUEST);
      await expect(locators.sidebar.request(SAVED_REQUEST)).toBeVisible();
    });

    await test.step('Verify the saved request keeps the example data', async () => {
      await expect(locators.tabs.activeRequestTab()).toContainText(SAVED_REQUEST);
      await expect(locators.tabs.activeTabDirty()).toHaveCount(0);
      await expect(locators.tabs.activeRequestTabMethod()).toHaveText('POST');
      await expect(locators.request.urlInput()).toContainText(EXAMPLE_URL);
    });

    await test.step('Verify the saved request still sends the example params, headers and body', async () => {
      await locators.request.sendButton().click();
      await expect(locators.response.statusCode()).toContainText('200');
      await expectResponseContains(page, ['"version": "v1"', `"x-api-token": "${API_TOKEN}"`, 'Hello World']);
    });
  });
});
