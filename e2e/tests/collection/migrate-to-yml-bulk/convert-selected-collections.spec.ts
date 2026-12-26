import fs from 'fs';
import path from 'path';
import { test, expect, closeElectronApp } from '../../../playwright';
import { buildBulkMigrateToYmlLocators, buildCommonLocators, openBulkMigrateToYmlModal } from '../../../pages';
import { waitForReadyPage, initBruCollection, writeBruRequest } from '../../../utils';

const toTemplatePath = (dir: string) => dir.split(path.sep).join('/');

const writeBruCollection = (dir: string, name: string) => {
  initBruCollection(dir, name);
  writeBruRequest(dir, 'ping', { seq: 1 });
  writeBruRequest(dir, 'create-order', { seq: 2, method: 'post' });
};

const expectConvertedOnDisk = (dir: string) => {
  expect(fs.existsSync(path.join(dir, 'opencollection.yml'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'bruno.json'))).toBe(false);
  expect(fs.existsSync(path.join(dir, 'ping.yml'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'ping.bru'))).toBe(false);
};

const expectBruOnDisk = (dir: string) => {
  expect(fs.existsSync(path.join(dir, 'bruno.json'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'opencollection.yml'))).toBe(false);
  expect(fs.existsSync(path.join(dir, 'ping.bru'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'create-order.bru'))).toBe(true);
};

test.describe('Bulk convert collections to YML', () => {
  test('converts the selected collections, restores the one that fails, converts it on retry and leaves unselected ones as BRU', async ({ launchElectronApp, createTmpDir }) => {
    const root = await createTmpDir('migrate-to-yml-bulk');
    const dirs = {
      payments: path.join(root, 'payments'),
      orders: path.join(root, 'orders'),
      billing: path.join(root, 'billing'),
      inventory: path.join(root, 'inventory'),
      notifications: path.join(root, 'notifications')
    };

    writeBruCollection(dirs.payments, 'Payments');
    writeBruCollection(dirs.orders, 'Orders');
    // A yml file already sitting where the migration would write makes main abort and restore
    // this collection, so the run has one failure.
    writeBruCollection(dirs.billing, 'Billing');
    fs.writeFileSync(path.join(dirs.billing, 'ping.yml'), 'info:\n  name: ping\n');
    writeBruCollection(dirs.inventory, 'Inventory');
    fs.mkdirSync(dirs.notifications);
    fs.writeFileSync(path.join(dirs.notifications, 'opencollection.yml'), 'opencollection: "1.0.0"\ninfo:\n  name: Notifications\n');

    const app = await launchElectronApp({
      initUserDataPath: path.join(__dirname, 'init-user-data'),
      templateVars: Object.fromEntries(Object.entries(dirs).map(([key, dir]) => [key, toTemplatePath(dir)]))
    });
    const page = await waitForReadyPage(app);
    const bulk = buildBulkMigrateToYmlLocators(page);
    const { titleBar, workspaceOverview } = buildCommonLocators(page);

    try {
      await test.step('Workspace overview flags the four BRU collections', async () => {
        await titleBar.homeButton().click();
        await expect(bulk.banner()).toContainText('4 collections use the BRU file format');

        await expect(workspaceOverview.collectionCard('Payments').getByText('BRU', { exact: true })).toBeVisible();
        await expect(workspaceOverview.collectionCard('Notifications').getByText('BRU', { exact: true })).toHaveCount(0);
      });

      await test.step('The modal lists only BRU collections, all selected', async () => {
        await openBulkMigrateToYmlModal(page);
        await expect(bulk.modalTitle()).toHaveText('Convert collections to YML');
        await expect(bulk.rows()).toHaveCount(4);
        await expect(bulk.row('Notifications')).toHaveCount(0);
        await expect(bulk.ymlCount()).toHaveText('1 other collection in this workspace already uses YML.');
        await expect(bulk.submitButton()).toHaveText('Convert 4 collections');
      });

      await test.step('Unselecting a collection updates the convert button', async () => {
        await bulk.rowCheckbox('Inventory').click();
        await expect(bulk.submitButton()).toHaveText('Convert 3 collections');
      });

      await test.step('Converting finishes with two converted and one failed', async () => {
        await bulk.submitButton().click();
        await expect(bulk.summary()).toHaveText('2 converted · 1 failed', { timeout: 30000 });
        await expect(bulk.modalTitle()).toHaveText('Conversion finished with errors');

        await expect(bulk.rows()).toHaveCount(3);
        await expect(bulk.row('Payments')).toHaveAttribute('data-status', 'done');
        await expect(bulk.row('Orders')).toHaveAttribute('data-status', 'done');
        await expect(bulk.row('Billing')).toHaveAttribute('data-status', 'failed');
        await expect(bulk.rowError('Billing')).toContainText('already exist');
        await expect(bulk.failureHint()).toBeVisible();
        await expect(bulk.retryButton()).toHaveText('Retry 1 collection');
      });

      await test.step('Converted collections are yml on disk, the failed and unselected ones are not converted', async () => {
        expectConvertedOnDisk(dirs.payments);
        expectConvertedOnDisk(dirs.orders);
        expectBruOnDisk(dirs.billing);
        expectBruOnDisk(dirs.inventory);
      });

      await test.step('Retry converts the failed collection once the conflicting file is gone', async () => {
        fs.rmSync(path.join(dirs.billing, 'ping.yml'));
        await bulk.retryButton().click();
        await expect(bulk.summary()).toHaveText('3 converted', { timeout: 30000 });
        await expect(bulk.modalTitle()).toHaveText('Conversion finished');
        await expect(bulk.row('Billing')).toHaveAttribute('data-status', 'done');
        await expect(bulk.retryButton()).toHaveCount(0);
        expectConvertedOnDisk(dirs.billing);
      });

      await test.step('Closing the modal leaves only the unselected collection in the banner', async () => {
        await bulk.submitButton().click();
        await expect(bulk.modal()).toBeHidden();
        await expect(bulk.banner()).toContainText('1 collection uses the BRU file format');
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
