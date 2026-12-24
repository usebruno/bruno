import { test, expect } from '../../playwright';
import {
  buildMockServerLocators,
  createMockServerFromCollectionThroughModal,
  openMockServerSettings
} from '../../pages';

const COLLECTION_NAME = 'mock-server-test-collection';
const EXISTING_SERVER_NAME = 'Existing Mock Server';
const TARGET_SERVER_NAME = 'Editable Mock Server';
const UPDATED_SERVER_NAME = 'Updated Mock Server';
const OVER_MAX_LENGTH_NAME = 'a'.repeat(256);
const OVER_LIMIT_PORT = '70000';
const DELAY_MS = '250';

test.describe('Mock Server Settings Modal', () => {
  test('TC-5470: Verify Mock Server Settings modal name, source, port validations and successful save', async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    for (const serverName of [EXISTING_SERVER_NAME, TARGET_SERVER_NAME]) {
      await createMockServerFromCollectionThroughModal(page, COLLECTION_NAME, serverName, {
        syncOnCreate: false
      });
    }

    await openMockServerSettings(page, TARGET_SERVER_NAME);
    const defaultPort = await ms.portInput().inputValue();

    await test.step('Verify negative name validations (empty, duplicate, >255 chars)', async () => {
      await ms.nameInput().fill('');
      await ms.modalSubmit().click();
      await expect(ms.nameRequiredError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.nameInput().fill(EXISTING_SERVER_NAME);
      await ms.modalSubmit().click();
      await expect(ms.duplicateNameError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.nameInput().fill(OVER_MAX_LENGTH_NAME);
      await ms.modalSubmit().click();
      await expect(ms.nameMaxLengthError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.nameInput().fill(TARGET_SERVER_NAME);
    });

    await test.step('Verify source required validations for Collection and API Spec', async () => {
      await ms.sourceCollectionRadio().click();
      await ms.collectionSelect().selectOption('');
      await ms.modalSubmit().click();
      await expect(ms.collectionRequiredError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.sourceSpecRadio().click();
      await ms.modalSubmit().click();
      await expect(ms.specRequiredError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.sourceCollectionRadio().click();
      await ms.collectionSelect().selectOption({ label: COLLECTION_NAME });
    });

    await test.step('Verify port validations in Advanced settings', async () => {
      await ms.portInput().fill('');
      await ms.modalSubmit().click();
      await expect(ms.portRequiredError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.portInput().fill('0');
      await expect(ms.portInput()).toHaveValue('');
      await ms.modalSubmit().click();
      await expect(ms.portRequiredError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();

      await ms.portInput().fill(OVER_LIMIT_PORT);
      await ms.modalSubmit().click();
      await expect(ms.portMaxError()).toBeVisible();
      await expect(ms.createModal()).toBeVisible();
    });

    await test.step('Save valid name, port, and delay and verify changes persist', async () => {
      await ms.nameInput().fill(UPDATED_SERVER_NAME);
      await ms.portInput().fill(defaultPort);
      await ms.settingsDelayInput().fill(DELAY_MS);
      await ms.modalSubmit().click();

      await expect(ms.createModal()).not.toBeVisible();
      await expect(ms.sidebarItem(UPDATED_SERVER_NAME)).toBeVisible();
      await expect(ms.dashboardNameInput()).toHaveValue(UPDATED_SERVER_NAME);
      await expect(ms.delayInput()).toHaveValue(DELAY_MS);
    });

    await openMockServerSettings(page, UPDATED_SERVER_NAME);

    await test.step('Verify saved port and delay, then switch source to Standalone and save', async () => {
      await expect(ms.portInput()).toHaveValue(defaultPort);
      await expect(ms.settingsDelayInput()).toHaveValue(DELAY_MS);

      await ms.sourceManualRadio().click();
      await ms.modalSubmit().click();

      await expect(ms.createModal()).not.toBeVisible();
      await expect(ms.sourcePath()).toHaveCount(0);
    });
  });
});
