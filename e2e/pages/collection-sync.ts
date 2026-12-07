import { test, Page } from '../playwright';
import { buildSidebarLocators } from './sidebar/collection-tree';

export const buildCollectionSyncLocators = (page: Page) => {
  const dialog = () => page.locator('.bruno-modal-card').filter({ hasText: 'Collection Sync' });

  return {
    dialog,
    urlInput: () => page.getByTestId('collection-sync-url'),
    checkButton: () => page.getByTestId('collection-sync-check'),
    fileInput: () => page.getByTestId('collection-sync-file'),
    changes: () => page.getByTestId('collection-sync-changes'),
    added: () => page.getByTestId('collection-sync-added'),
    updated: () => page.getByTestId('collection-sync-updated'),
    removed: () => page.getByTestId('collection-sync-removed'),
    upToDate: () => page.getByTestId('collection-sync-up-to-date'),
    updateButton: () => page.getByTestId('collection-sync-submit-btn')
  };
};

export const openCollectionSync = async (page: Page, collectionName: string) => {
  await test.step(`Open Collection Sync of "${collectionName}"`, async () => {
    const sidebar = buildSidebarLocators(page);
    const menu = sidebar.rowMenu(collectionName, 'collection');
    await sidebar.collectionRow(collectionName).hover();
    await menu.trigger().click();
    await menu.item('collection-sync').click();
    await buildCollectionSyncLocators(page).dialog().waitFor({ state: 'visible' });
  });
};

export const checkCollectionSyncUrl = async (page: Page) => {
  await test.step('Check the URL for updates', async () => {
    const sync = buildCollectionSyncLocators(page);
    await sync.checkButton().click();
    await sync.changes().or(sync.upToDate()).waitFor({ state: 'visible' });
  });
};

export const checkCollectionSyncFile = async (page: Page, file: string) => {
  await test.step(`Check ${file} for updates`, async () => {
    const sync = buildCollectionSyncLocators(page);
    await sync.fileInput().setInputFiles(file);
    await sync.changes().or(sync.upToDate()).waitFor({ state: 'visible' });
  });
};

export const updateCollectionFromSync = async (page: Page) => {
  await test.step('Update the collection', async () => {
    const sync = buildCollectionSyncLocators(page);
    await sync.updateButton().click();
    await sync.dialog().waitFor({ state: 'hidden' });
  });
};
