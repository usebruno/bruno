import { test, expect } from '../../../../playwright';
import path from 'path';
import fs from 'fs';

import { findEnvironmentByName, readExportedJson } from '../../../../utils';
import { openCollection, openEnvironmentConfigTab, buildCommonLocators, mockBrowseFiles } from '../../../../pages';

// Helper function to load expected fixtures
function loadExpectedFixture(fixturePath: string) {
  const fullPath = path.join(__dirname, '..', '../fixtures', 'environment-exports', fixturePath);
  console.log(fullPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

// Helper function to normalize dynamic fields for comparison
function normalizeExportedContent(content: any) {
  if (content.info) {
    // Replace dynamic fields with fixed values for comparison
    content.info.exportedAt = '2024-01-01T00:00:00.000Z';
    content.info.exportedUsing = 'Bruno/v1.0.0';
  }
  return content;
}

test.describe.serial('Collection Environment Export Tests', () => {
  test.describe.serial('folder exports', () => {
    test('should export single collection environment', async ({
      pageWithUserData: page,
      createTmpDir
    }) => {
      const exportDir = await createTmpDir('collection-env-export-single');

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Open export modal and configure export settings', async () => {
        // Click export button
        await page.locator('button[title="Export environment"]').click();

        // Verify export modal opens
        const exportModal = page.locator('.bruno-modal').filter({ hasText: 'Export Environments' });
        await expect(exportModal).toBeVisible();

        // Deselect all environments first
        await page.getByText('Deselect All').click();

        // Select only "local" environment
        const localEnvCheckbox = page.locator('label').filter({ hasText: 'local' }).locator('input[type="checkbox"]');
        await localEnvCheckbox.check();

        // Set export directory
        await page.locator('input[id="export-location"]').fill(exportDir);
      });

      await test.step('Execute export and close modal', async () => {
        // Export the environment
        await page.getByRole('button', { name: 'Export 1 Environment' }).click();
      });

      await test.step('Verify exported file and content', async () => {
        // Verify exported file exists
        const exportedFile = path.join(exportDir, 'local.json');

        expect(fs.existsSync(exportedFile)).toBe(true);

        // Verify file content matches expected fixture
        const exportedContent = await readExportedJson(exportedFile);
        const expectedContent = loadExpectedFixture('bruno-collection-environments/local.json');

        expect(normalizeExportedContent(exportedContent)).toEqual(expectedContent);
      });
    });

    test('should export multiple collection environments', async ({
      pageWithUserData: page,
      createTmpDir
    }) => {
      const exportDir = await createTmpDir('collection-env-export-multiple');

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Configure export settings for multiple environments', async () => {
        // Click export button
        await page.locator('button[title="Export environment"]').click();

        // Verify all environments are selected by default
        await expect(page.getByRole('checkbox', { name: 'Local' })).toBeChecked();
        await expect(page.getByRole('checkbox', { name: 'Prod' })).toBeChecked();

        // Select folder export format (default might be single JSON file)
        await page.getByText('Separate files in folder').click();

        // Set export directory
        await page.locator('input[id="export-location"]').fill(exportDir);
      });

      await test.step('Execute export and close modal', async () => {
        // Export all environments
        await page.getByRole('button', { name: /Export \d+ Environments?/ }).click();
      });

      await test.step('Verify exported files and content', async () => {
        // Verify exported files exist
        const exportPath = path.join(exportDir, 'bruno-collection-environments');
        expect(fs.existsSync(exportPath)).toBe(true);

        const expectedFiles = [
          'local.json',
          'prod.json'
        ];

        for (const fileName of expectedFiles) {
          const filePath = path.join(exportPath, fileName);
          expect(fs.existsSync(filePath)).toBe(true);

          // Verify file content matches expected fixture
          const content = await readExportedJson(filePath);
          const expectedContent = loadExpectedFixture(`bruno-collection-environments/${fileName}`);
          expect(normalizeExportedContent(content)).toEqual(expectedContent);
        }
      });
    });

    test('should generate unique names when the export directory already contains previously exported contents', async ({
      pageWithUserData: page,
      createTmpDir
    }) => {
      const exportDir = await createTmpDir('collection-env-export-conflict');

      await test.step('Setup existing export directory to simulate conflict', async () => {
        // Create existing export directory and file to simulate conflict
        const existingExportPath = path.join(exportDir, 'bruno-collection-environments');
        fs.mkdirSync(existingExportPath, { recursive: true });
        fs.writeFileSync(path.join(existingExportPath, 'local.json'), '{}');
      });

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Configure export settings with folder format', async () => {
        // Click export button
        await page.locator('button[title="Export environment"]').click();

        // Select folder export format (default might be single JSON file)
        await page.getByText('Separate files in folder').click();

        // Set export directory
        await page.locator('input[id="export-location"]').fill(exportDir);
      });

      await test.step('Execute export and close modal', async () => {
        // Export should succeed with unique names
        await page.getByRole('button', { name: 'Export 3 Environments' }).click();
      });

      await test.step('Verify unique naming and file content', async () => {
        // Verify original folder still exists
        const existingExportPath = path.join(exportDir, 'bruno-collection-environments');
        expect(fs.existsSync(existingExportPath)).toBe(true);
        expect(fs.existsSync(path.join(existingExportPath, 'local.json'))).toBe(true);

        // Verify new folder with unique name was created
        const uniqueExportPath = path.join(exportDir, 'bruno-collection-environments copy');
        expect(fs.existsSync(uniqueExportPath)).toBe(true);

        // Verify the new file exists in the unique folder
        const newExportedFile = path.join(uniqueExportPath, 'local.json');
        expect(fs.existsSync(newExportedFile)).toBe(true);

        // Verify file content matches expected fixture
        const exportedContent = await readExportedJson(newExportedFile);
        const expectedContent = loadExpectedFixture('bruno-collection-environments/local.json');
        expect(normalizeExportedContent(exportedContent)).toEqual(expectedContent);
      });
    });
  });

  test.describe.serial('json file exports', () => {
    test('should export single collection environment as object', async ({
      pageWithUserData: page,
      createTmpDir
    }) => {
      const exportDir = await createTmpDir('collection-env-export-single-object');

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open collection environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Configure export settings for single JSON file', async () => {
        await page.locator('button[title="Export environment"]').click();

        // Deselect all environments first
        await page.getByText('Deselect All').click();

        // Select only "local" environment
        const localEnvCheckbox = page.locator('label').filter({ hasText: 'local' }).locator('input[type="checkbox"]');
        await localEnvCheckbox.check();

        await page.getByText('Single JSON file').click();

        // Set export directory
        await page.locator('input[id="export-location"]').fill(exportDir);
      });

      await test.step('Execute export and verify success', async () => {
        // Export the environment
        await page.getByRole('button', { name: 'Export 1 Environment' }).click();

        // Verify success message
        await expect(page.getByText('Environment(s) exported successfully', { exact: false }).first()).toBeVisible();
      });

      await test.step('Verify exported file and content', async () => {
        // Verify exported file exists
        const exportedFile = path.join(exportDir, 'local.json');
        expect(fs.existsSync(exportedFile)).toBe(true);

        // Verify file content matches expected fixture
        const content = await readExportedJson(exportedFile);
        const expectedContent = loadExpectedFixture('local.json');
        expect(normalizeExportedContent(content)).toEqual(expectedContent);
      });
    });

    test('TC-864: should export multiple collection environments as single JSON file', { tag: '@sanity' }, async ({
      pageWithUserData: page,
      createTmpDir,
      reuseOrLaunchElectronApp
    }, testInfo) => {
      const { environment } = buildCommonLocators(page);
      const exportDir = await createTmpDir('collection-env-export-single-file');

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open collection environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Open the export modal', async () => {
        await environment.exportAction().click();
      });

      await test.step('Verify that all environments and the single JSON file format are selected by default', async () => {
        await expect(environment.exportModal.environmentCheckbox('derived')).toBeChecked();
        await expect(environment.exportModal.environmentCheckbox('local')).toBeChecked();
        await expect(environment.exportModal.environmentCheckbox('prod')).toBeChecked();
        await expect(environment.exportModal.singleFileFormat()).toBeChecked();
      });

      await test.step('Select the export location', async () => {
        const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });
        await mockBrowseFiles(electronApp, [exportDir]);
        await environment.exportModal.location().click();
      });

      await test.step('Verify that the selected location is shown', async () => {
        await expect(environment.exportModal.location()).toHaveValue(exportDir);
      });

      await test.step('Execute export and verify success', async () => {
        // Export the environments
        await page.getByRole('button', { name: 'Export 3 Environments' }).click();

        // Verify success message
        await expect(page.getByText('Environment(s) exported successfully', { exact: false }).first()).toBeVisible();
      });

      await test.step('Verify exported file and content', async () => {
        // Verify exported file exists
        const exportedFile = path.join(exportDir, 'bruno-collection-environments.json');
        expect(fs.existsSync(exportedFile)).toBe(true);

        // Verify file content matches expected fixture
        const content = await readExportedJson(exportedFile);
        const expectedContent = loadExpectedFixture('bruno-collection-environments.json');
        expect(normalizeExportedContent(content)).toEqual(expectedContent);
      });
    });

    test('should generate unique names when the export directory already contains previously exported contents', async ({
      pageWithUserData: page,
      createTmpDir
    }) => {
      const exportDir = await createTmpDir('collection-env-export-single-object');

      await test.step('Setup existing export file to simulate conflict', async () => {
        // Create existing export directory and file to simulate conflict
        const existingExportJsonPath = path.join(exportDir, 'local.json');
        fs.writeFileSync(existingExportJsonPath, '{}');
      });

      await test.step('Open collection and navigate to environment settings', async () => {
        // Open the collection from sidebar
        await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

        // Open collection environment settings
        await page.getByTestId('environment-selector-trigger').click();
        await page.getByTestId('env-tab-collection').click();
        await page.getByText('Configure', { exact: true }).click();

        const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
        await expect(envTab).toBeVisible();
      });

      await test.step('Configure export settings for single JSON file', async () => {
        await page.locator('button[title="Export environment"]').click();

        // Deselect all environments first
        await page.getByText('Deselect All').click();

        // Select only "local" environment
        const localEnvCheckbox = page.locator('label').filter({ hasText: 'local' }).locator('input[type="checkbox"]');
        await localEnvCheckbox.check();

        await page.getByText('Single JSON file').click();

        // Set export directory
        await page.locator('input[id="export-location"]').fill(exportDir);
      });

      await test.step('Execute export and close modal', async () => {
        // Export should succeed with unique names
        await page.getByRole('button', { name: 'Export 1 Environment' }).click();
      });

      await test.step('Verify unique naming and file content', async () => {
        // Verify original file still exists
        const existingExportJsonPath = path.join(exportDir, 'local.json');
        expect(fs.existsSync(existingExportJsonPath)).toBe(true);

        // Verify new file with unique name was created
        const uniqueExportPath = path.join(exportDir, 'local copy.json');
        expect(fs.existsSync(uniqueExportPath)).toBe(true);

        // Verify file content matches expected fixture
        const exportedContent = await readExportedJson(uniqueExportPath);
        const expectedContent = loadExpectedFixture('local.json');
        expect(normalizeExportedContent(exportedContent)).toEqual(expectedContent);
      });
    });
  });

  test('should warn about a left-out parent environment and export the chain once it is selected', async ({
    pageWithUserData: page,
    createTmpDir
  }) => {
    const exportDir = await createTmpDir('collection-env-export-extends');
    const { environment } = buildCommonLocators(page);

    await test.step('Open collection and navigate to environment settings', async () => {
      await openCollection(page, 'Environment Export Test Collection');
      await openEnvironmentConfigTab(page);
    });

    await test.step('Selecting only the inheriting environment warns about its parent', async () => {
      await environment.exportAction().click();
      await expect(environment.exportModal.root()).toBeVisible();

      await environment.exportModal.deselectAll().click();
      await environment.exportModal.environmentCheckbox('derived').check();

      await expect(environment.exportModal.inheritanceWarning()).toHaveText('inherits local');
    });

    await test.step('Selecting the parent clears the warning', async () => {
      await environment.exportModal.environmentCheckbox('local').check();

      await expect(environment.exportModal.inheritanceWarning()).toHaveCount(0);
    });

    await test.step('The exported environment names the one it extends', async () => {
      await environment.exportModal.location().fill(exportDir);
      await environment.exportModal.submit().click();
      await expect(environment.exportModal.root()).toBeHidden();

      const exported = await readExportedJson(path.join(exportDir, 'bruno-collection-environments.json'));
      const expected = loadExpectedFixture('bruno-collection-environments.json');

      expect(findEnvironmentByName(exported.environments, 'derived')).toEqual(
        findEnvironmentByName(expected.environments, 'derived')
      );
      expect(findEnvironmentByName(exported.environments, 'local').extends).toBeUndefined();
    });
  });

  // common tests
  test('should not be able to export, when no environments are selected', async ({
    pageWithUserData: page,
    createTmpDir
  }) => {
    const exportDir = await createTmpDir('collection-env-export-no-selection');

    await test.step('Open collection and navigate to environment settings', async () => {
      // Open the collection from sidebar
      await page.locator('#sidebar-collection-name').filter({ hasText: 'Environment Export Test Collection' }).click();

      // Open environment settings
      await page.getByTestId('environment-selector-trigger').click();
      await page.getByTestId('env-tab-collection').click();
      await page.getByText('Configure', { exact: true }).click();

      const envTab = page.locator('.request-tab').filter({ hasText: 'Environments' });
      await expect(envTab).toBeVisible();
    });

    await test.step('Open export modal and deselect all environments', async () => {
      // Click export button
      await page.getByRole('button', { name: 'Export Environment' }).click();

      // Deselect all environments
      await page.getByText('Deselect All').click();
    });

    await test.step('Verify export button is disabled when no environments selected', async () => {
      // Verify export button is disabled
      await expect(page.getByRole('button', { name: 'Export Environments' })).toBeDisabled();
    });
  });
});
