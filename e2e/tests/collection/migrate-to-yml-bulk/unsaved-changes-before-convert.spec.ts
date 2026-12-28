import fs from 'fs';
import path from 'path';
import { test, expect, closeElectronApp } from '../../../playwright';
import {
  buildBulkMigrateToYmlLocators,
  buildCommonLocators,
  discardAllDraftsAndMigrate,
  fillRequestUrl,
  openBulkMigrateToYmlModal,
  openRequest,
  returnFromDraftsStep
} from '../../../pages';
import { waitForReadyPage, initBruCollection, writeBruRequest } from '../../../utils';

const toTemplatePath = (dir: string) => dir.split(path.sep).join('/');

const EDITED_SUFFIX = '/edited';

test.describe('Bulk convert collections to YML with unsaved changes', () => {
  test('flags the collection with unsaved changes and converts the on-disk state after Discard All', async ({ launchElectronApp, createTmpDir }) => {
    const root = await createTmpDir('migrate-to-yml-bulk-drafts');
    const dirs = {
      payments: path.join(root, 'payments'),
      orders: path.join(root, 'orders')
    };
    initBruCollection(dirs.payments, 'Payments');
    writeBruRequest(dirs.payments, 'ping', { seq: 1 });
    initBruCollection(dirs.orders, 'Orders');
    writeBruRequest(dirs.orders, 'ping', { seq: 1 });

    const app = await launchElectronApp({
      initUserDataPath: path.join(__dirname, 'init-user-data-drafts'),
      templateVars: Object.fromEntries(Object.entries(dirs).map(([key, dir]) => [key, toTemplatePath(dir)]))
    });
    const page = await waitForReadyPage(app);
    const { migrateToYml: drafts, tabs, titleBar, workspaceOverview } = buildCommonLocators(page);
    const bulk = buildBulkMigrateToYmlLocators(page);

    try {
      await test.step('Edit a request in Orders without saving', async () => {
        await openRequest(page, 'Orders', 'ping', { persist: true });
        await fillRequestUrl(page, EDITED_SUFFIX);
        await expect(tabs.tabDraftIndicator(tabs.activeRequestTab())).toBeVisible();
      });

      await test.step('The selection list marks Orders as having unsaved changes', async () => {
        await openBulkMigrateToYmlModal(page);
        await expect(bulk.row('Orders')).toContainText('1 unsaved');
        await expect(bulk.row('Payments')).not.toContainText('unsaved');
      });

      await test.step('Convert opens the unsaved changes step, and Back returns to the selection', async () => {
        await bulk.submitButton().click();
        await expect(drafts.draftsStep()).toBeVisible();
        await expect(drafts.draftsItems()).toContainText(['Request: ping']);

        await returnFromDraftsStep(page);
        await expect(bulk.modalTitle()).toHaveText('Convert collections to YML');
        await expect(bulk.submitButton()).toHaveText('Convert 2 collections');
      });

      await test.step('Discard All converts both collections', async () => {
        await bulk.submitButton().click();
        await expect(drafts.draftsStep()).toBeVisible();
        await discardAllDraftsAndMigrate(page);
        await expect(bulk.summary()).toHaveText('2 converted', { timeout: 30000 });
      });

      await test.step('The discarded edit is not in the converted request', async () => {
        const convertedRequest = fs.readFileSync(path.join(dirs.orders, 'ping.yml'), 'utf8');
        expect(convertedRequest).not.toContain(EDITED_SUFFIX);
        expect(fs.existsSync(path.join(dirs.payments, 'opencollection.yml'))).toBe(true);
      });

      await test.step('With no BRU collections left, the overview hides the banner', async () => {
        await bulk.submitButton().click();
        await expect(bulk.modal()).toBeHidden();
        await titleBar.homeButton().click();
        await expect(workspaceOverview.collectionCard('Payments')).toBeVisible();
        await expect(bulk.banner()).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
