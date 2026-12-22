import {
  test,
  expect,
  Page,
  Locator
} from '../../playwright';
import { openCollection } from './manage';
import { selectImportFiles } from '../open-collection-modal/import-page';

/**
 * Locators for the Import Collection modals and the import-issues toast.
 */
export const buildImportCollectionLocators = (page: Page) => ({
  locationModal: () => page.locator('[data-testid="import-collection-location-modal"]'),
  locationInput: () => page.locator('#collection-location'),
  folderArrangementLabel: () => page.getByTestId('import-collection-location-modal').getByText('Folder arrangement', { exact: true }),
  groupingDropdown: () => page.getByTestId('import-collection-location-modal').getByTestId('grouping-dropdown'),
  groupingOption: (value: string) => page.getByTestId('import-collection-location-modal').getByTestId(`grouping-option-${value}`),
  optionsMenuButton: () => page.getByTestId('import-collection-location-modal').getByTestId('show-advanced-options'),
  advancedOptionsToggle: () => page.getByTestId('show-advanced-options-toggle'),
  preserveScriptsToggle: () => page.getByTestId('preserve-scripts-toggle'),
  checkForSpecUpdatesToggle: () => page.getByTestId('check-for-spec-updates-toggle'),
  checkForSpecUpdatesLabel: () => page.getByTestId('check-for-spec-updates-label'),
  advancedSectionToggle: () => page.getByTestId('import-advanced-section-toggle'),
  authPlacementToggle: () => page.getByTestId('auth-placement-toggle'),
  authPlacementDescription: () => page.getByTestId('auth-placement-description'),
  requestNameSourceDropdown: () => page.getByTestId('request-name-source-dropdown'),
  requestNameSourceOption: (value: string) => page.getByTestId(`request-name-source-option-${value.toLowerCase()}`),
  requestNameSourceLabel: () => page.getByTestId('import-collection-location-modal').getByText('Naming requests', { exact: true }),
  requestNameSourceDescription: () => page.getByTestId('request-name-source-description'),
  requestNameSourceInfo: () => page.getByTestId('request-name-source-info'),
  requestNameSourceInfoTooltip: () => page.getByTestId('request-name-source-info-tooltip'),
  bulkModal: () => page.getByTestId('bulk-import-collection-location-modal'),
  bulkFormatSelect: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('bulk-import-collection-format-selector'),
  bulkLocationInput: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('bulk-import-collection-location-input'),
  bulkSubmitButton: () => page.getByTestId('bulk-import-collection-location-modal-submit-btn'),
  bulkOpenApiConfigurationToggle: () => page.getByTestId('bulk-import-collection-location-modal').getByRole('button', { name: 'OpenAPI Import configuration' }),
  bulkFolderArrangementLabel: () => page.getByTestId('bulk-import-collection-location-modal').getByText('Folder arrangement', { exact: true }),
  bulkGroupingDropdown: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('grouping-dropdown'),
  bulkGroupingOption: (value: string) => page.getByTestId('bulk-import-collection-location-modal').getByTestId(`grouping-option-${value}`),
  bulkSpecUpdatesToggle: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('bulk-import-check-for-spec-updates'),
  bulkSpecUpdatesDescription: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('bulk-import-check-for-spec-updates-description'),
  bulkSwagger2SyncNote: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('bulk-import-swagger2-sync-note'),
  bulkSelectAllCollectionsToggle: () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('selection-section-collections').getByTestId('selection-select-all-toggle'),
  bulkCollectionCheckbox: (fileName: string) => page.getByTestId('bulk-import-collection-location-modal').getByTestId('selection-section-collections').getByRole('listitem').filter({ has: page.getByText(fileName, { exact: true }) }).getByRole('checkbox'),
  ...(() => {
    const bulkCollectionsSection = () => page.getByTestId('bulk-import-collection-location-modal').getByTestId('selection-section-collections');
    const bulkCollectionsList = () => bulkCollectionsSection().getByTestId('selection-list');
    return {
      bulkCollectionsCount: () => bulkCollectionsSection().getByTestId('selection-count'),
      bulkCollectionsSearchInput: () => bulkCollectionsSection().getByTestId('selection-search-input'),
      bulkSelectAllCollectionsCheckbox: () => bulkCollectionsSection().getByTestId('selection-select-all-toggle').getByRole('checkbox'),
      bulkCollectionsList,
      bulkCollectionCheckboxes: () => bulkCollectionsList().getByRole('checkbox'),
      bulkCollectionTitle: (name: string) => bulkCollectionsList().getByText(name, { exact: true })
    };
  })(),
  bulkCollectionName: (name: string) => page.getByTestId('bulk-import-collection-location-modal').getByTestId('selection-section-collections').getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) }).getByTestId('selection-item-title'),
  envOption: (name: string) => page.locator('.dropdown-item').getByText(name, { exact: true }),
  browseLink: (root?: Locator) => (root ?? page).getByTestId('import-collection-browse-link'),
  importButton: (root?: Locator) => (root ?? page).getByTestId('import-collection-location-modal-submit-btn'),
  formatSelect: (root?: Locator) => (root ?? page).locator('#format'),
  ...(() => {
    const issuesToast = () => page.getByTestId('import-issues-toast').last();
    return {
      issuesToast,
      issuesToastTitle: () => issuesToast().getByTestId('import-issues-toast-title'),
      issuesToastCopyBtn: () => issuesToast().getByTestId('import-issues-copy-btn'),
      issuesToastReportBtn: () => issuesToast().getByTestId('import-issues-report-btn'),
      issuesToastIncludeItemsCheckbox: () => issuesToast().getByTestId('import-issues-include-items-checkbox'),
      issuesToastCloseBtn: () => issuesToast().getByTestId('import-issues-toast-close'),
      issuesToastUrlTooLongWarning: () => issuesToast().getByTestId('import-issues-url-too-long-warning')
    };
  })()
});

const buildLocators = (page: Page) => ({
  import: buildImportCollectionLocators(page)
});

/**
 * Dismiss all import issues toasts (they use infinite duration and persist across tests).
 * @param page - The page object
 * @returns void
 */
export const dismissImportIssuesToasts = async (page: Page) => {
  await test.step('Dismiss import issues toasts', async () => {
    const toasts = page.getByTestId('import-issues-toast');
    while (await toasts.count() > 0) {
      const toast = toasts.first();
      await toast.getByTestId('import-issues-toast-close').click();
      await expect(toast).not.toBeVisible({ timeout: 5000 });
    }
  });
};

/**
 * Import a collection from a file
 * @param page - The page object
 * @param filePath - The path to the collection file to import
 * @param collectionLocation - The directory where the collection will be saved
 * @param options - Optional settings for import
 * @returns void
 */
export type ImportCollectionOptions = {
  expectedCollectionName?: string;
  expectIssues?: boolean;
  sidebarTimeout?: number;
  preserveScripts?: boolean;
  checkForSpecUpdates?: boolean;
  authPlacement?: 'request' | 'collection';
  requestNameSource?: 'summary' | 'operationId' | 'description' | 'path';
  groupBy?: 'tags' | 'path';
};

export const importCollection = async (
  page: Page,
  filePath: string,
  collectionLocation: string,
  options: ImportCollectionOptions = {}
) => {
  await test.step(`Import collection from "${filePath}"`, async () => {
    const locators = buildLocators(page);

    await selectImportFiles(page, [filePath]);

    // Wait for location modal to appear
    const locationModal = page.locator('[data-testid="import-collection-location-modal"]');
    await locationModal.waitFor({ state: 'visible', timeout: 10000 });
    await expect(locationModal.locator('.bruno-modal-header-title')).toContainText('Import Collection');

    // Verify expected collection name if provided
    if (options.expectedCollectionName) {
      await expect(locationModal.getByText(options.expectedCollectionName)).toBeVisible();
    }

    if (options.groupBy) {
      await locators.import.groupingDropdown().click();
      await locators.import.groupingOption(options.groupBy).click();
    }

    if (options.checkForSpecUpdates !== undefined) {
      const checkForSpecUpdatesToggle = locators.import.checkForSpecUpdatesToggle();
      await expect(locators.import.checkForSpecUpdatesLabel()).toHaveText('Check for Spec Updates');
      if (options.checkForSpecUpdates) {
        await checkForSpecUpdatesToggle.check();
        await expect(checkForSpecUpdatesToggle).toBeChecked();
      } else {
        await expect(checkForSpecUpdatesToggle).not.toBeChecked();
      }
    }

    if (options.preserveScripts || options.authPlacement || options.requestNameSource) {
      await locators.import.advancedSectionToggle().click();
    }

    if (options.preserveScripts) {
      const preserveScriptsToggle = locators.import.preserveScriptsToggle();
      await preserveScriptsToggle.check();
      await expect(preserveScriptsToggle).toBeChecked();
    }

    if (options.authPlacement) {
      const authPlacementToggle = locators.import.authPlacementToggle();
      await expect(locators.import.authPlacementDescription()).toHaveText('Requests inherit auth from collection instead of getting their own copy.');
      if (options.authPlacement === 'collection') {
        await authPlacementToggle.check();
        await expect(authPlacementToggle).toBeChecked();
      } else {
        await expect(authPlacementToggle).not.toBeChecked();
      }
    }

    if (options.requestNameSource) {
      await locators.import.requestNameSourceDropdown().click();
      await locators.import.requestNameSourceOption(options.requestNameSource).click();
    }

    // Set location and import
    await page.locator('#collection-location').fill(collectionLocation);
    await locationModal.getByRole('button', { name: 'Import' }).click();

    // Wait for collection to appear in sidebar
    if (options.expectedCollectionName) {
      await expect(
        page.locator('#sidebar-collection-name').filter({ hasText: options.expectedCollectionName })
      ).toBeVisible({ timeout: options.sidebarTimeout ?? 5000 });
    }

    // Wait for import issues toast if expected
    if (options.expectIssues) {
      await expect(locators.import.issuesToast()).toBeVisible({ timeout: 10000 });
    }

    if (options.expectedCollectionName) {
      await openCollection(page, options.expectedCollectionName);
    }
  });
};

/**
 * Open the Bulk Import modal by importing multiple files at once.
 * Selecting more than one file routes the import flow to the Bulk Import modal
 * (instead of the single-collection location modal).
 * @param page - The page object
 * @param filePaths - Absolute paths of the files to import (must be 2 or more)
 */
export const openBulkImportModal = async (page: Page, filePaths: string[]) => {
  await test.step('Open the Bulk Import modal', async () => {
    const locators = buildLocators(page);

    await selectImportFiles(page, filePaths);
    await locators.import.bulkModal().waitFor({ state: 'visible' });
  });
};
