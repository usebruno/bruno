import { test, expect } from '../../../playwright';
import * as path from 'path';
import {
  buildCommonLocators,
  closeAllCollections,
  dismissModalIfOpen,
  importCollection,
  openCollection,
  readScriptContent
} from '../../../pages';
import {
  buildPostmanPackageReportLocators,
  closePackageReport
} from '../../../pages/collection/postman-package-report';

const fixture = (name: string) => path.resolve(__dirname, 'fixtures', name);

test.describe('Import Postman Collection - script package report', () => {
  test.afterEach(async ({ page }) => {
    await dismissModalIfOpen(page);
    await closeAllCollections(page);
  });

  test('TC-2593: @team/* and postman-collection are listed as not supported in Bruno', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const report = buildPostmanPackageReportLocators(page);
    const importDir = await createTmpDir('postman-package-unsupported');

    await test.step('Import a Postman collection whose script requires @team/shared-utils and postman-collection', async () => {
      await importCollection(page, fixture('postman-package-unsupported.json'), importDir);
    });

    await test.step('The dialog lists both packages under "Not supported in Bruno"', async () => {
      await expect(report.unsupportedSection()).toContainText('Not supported in Bruno');
      await expect(report.unsupportedPackages()).toHaveText(['@team/shared-utils', 'postman-collection']);
    });

    await test.step('Close the dialog; the collection is imported', async () => {
      await closePackageReport(page, 'confirm');
      await expect(sidebar.collection('Postman Packages Unsupported')).toBeVisible();
    });
  });

  test('TC-2592: external npm packages are listed with an npm install command', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const report = buildPostmanPackageReportLocators(page);
    const importDir = await createTmpDir('postman-package-external');

    await test.step('Import a Postman collection whose script requires ajv, cheerio, csv-parse and xml2js', async () => {
      await importCollection(page, fixture('postman-package-external.json'), importDir);
    });

    await test.step('The dialog lists the 4 packages with an npm install command', async () => {
      await expect(report.title()).toHaveText('Install packages');
      await expect(report.needsInstallPackages()).toHaveText(['ajv', 'cheerio', 'csv-parse', 'xml2js']);
      await expect(report.installCommand()).toHaveText('npm install --save ajv cheerio csv-parse xml2js');
      await expect(report.confirmButton()).toHaveText('Install 4 packages');
    });

    await test.step('Skip the install; the collection is imported', async () => {
      await closePackageReport(page, 'skip');
      await expect(sidebar.collection('Postman Packages External')).toBeVisible();
    });
  });

  test('TC-2591: chai, lodash and moment show that Developer Mode is required', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const report = buildPostmanPackageReportLocators(page);
    const importDir = await createTmpDir('postman-package-developer-mode');

    await test.step('Import a Postman collection whose script requires chai, moment and lodash', async () => {
      await importCollection(page, fixture('postman-package-developer-mode.json'), importDir);
    });

    await test.step('The dialog says the scripts need Developer Mode and lists the 3 libraries', async () => {
      await expect(report.title()).toHaveText('Install packages');
      await expect(report.devModeSection()).toContainText('Scripts use libraries that need Developer Mode');
      await expect(report.devModePackages()).toHaveText(['chai', 'lodash', 'moment']);
      await expect(report.switchToDeveloperModeButton()).toBeVisible();
      await expect(report.confirmButton()).toHaveText('Done');
    });

    await test.step('Close the dialog; the collection is imported', async () => {
      await closePackageReport(page, 'confirm');
      await expect(sidebar.collection('Postman Packages Developer Mode')).toBeVisible();
    });
  });

  test('TC-2590: safe packages import without any install or Developer Mode prompt', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, import: importLocators } = buildCommonLocators(page);
    const report = buildPostmanPackageReportLocators(page);
    const importDir = await createTmpDir('postman-package-safe-mode');

    await test.step('Import a Postman collection whose script requires uuid, axios, jsonwebtoken, path and nanoid', async () => {
      await importCollection(page, fixture('postman-package-safe-mode.json'), importDir, {
        expectedCollectionName: 'Postman Packages Safe Mode'
      });
    });

    await test.step('The collection is imported and no package dialog is shown', async () => {
      await expect(importLocators.locationModal()).toBeHidden();
      await expect(sidebar.request('Package Request')).toBeVisible();
      await expect(report.modal()).toBeHidden();
    });
  });

  test('TC-2589: pm.require(\'npm:lodash@4.17.21\') is imported as require(\'lodash\')', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, request } = buildCommonLocators(page);
    const importDir = await createTmpDir('postman-package-require-translation');

    await test.step('Import a Postman collection whose script uses pm.require(\'npm:lodash@4.17.21\')', async () => {
      await importCollection(page, fixture('postman-package-require-translation.json'), importDir);
    });

    await test.step('Close the Developer Mode dialog raised for lodash', async () => {
      await closePackageReport(page, 'confirm');
    });

    await test.step('Open the imported request', async () => {
      await openCollection(page, 'Postman Packages Require Translation');
      await sidebar.request('Package Request').click();
      await expect(request.pane()).toBeVisible();
    });

    await test.step('The pre-request script uses require(\'lodash\') without pm., npm: or the version', async () => {
      const script = await readScriptContent(page, 'pre-request');
      expect(script).toContain('const _ = require(\'lodash\');');
      expect(script).toContain('console.log(_.capitalize(\'bruno\'));');
      expect(script).not.toContain('pm.require');
      expect(script).not.toContain('npm:');
      expect(script).not.toContain('@4.17.21');
    });
  });

  test('TC-2588: pm.require and require syntaxes in pre-request and test scripts are all detected', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const report = buildPostmanPackageReportLocators(page);
    const importDir = await createTmpDir('postman-package-require-syntaxes');

    await test.step('Import a Postman collection using pm.require(\'ajv\'), pm.require(\'npm:xml2js\'), pm.require(\'npm:csv-parse@5.5.6\') and require(\'yaml\')', async () => {
      await importCollection(page, fixture('postman-package-require-syntaxes.json'), importDir);
    });

    await test.step('All 4 packages are detected and listed for install', async () => {
      await expect(report.needsInstallPackages()).toHaveText(['ajv', 'csv-parse', 'xml2js', 'yaml']);
      await expect(report.installCommand()).toHaveText('npm install --save ajv csv-parse xml2js yaml');
    });

    await test.step('Skip the install; the collection is imported', async () => {
      await closePackageReport(page, 'skip');
      await expect(sidebar.collection('Postman Packages Require Syntaxes')).toBeVisible();
    });
  });
});
