import {
  Locator,
  Page,
  expect,
  test
} from '../../playwright';
import { buildSidebarLocators } from '../sidebar/collection-tree';
import { buildTitleBarLocators } from '../app-shell/title-bar';

/**
 * Migrate-to-yml UI: the "Convert to YML" entry points, the app-level migration
 * modal (confirm view + locked progress view with a Cancel button), and the
 * "Unsaved changes" drafts-resolution step that gates migration on any collection
 * draft (request, folder, collection settings, environments, transient requests).
 */
export const buildMigrateToYmlLocators = (page: Page) => {
  const modal = () => page.getByRole('dialog').filter({ hasText: 'Migrate to YML format' });
  const draftsStep = () => page.getByTestId('migration-drafts-step');
  const draftsTransientRow = (name: string) =>
    page.locator(`[data-testid="migration-drafts-transient-row"][data-transient-name=${JSON.stringify(name)}]`);

  return {
    modal,
    modalTitle: () => modal().getByTestId('modal-title'),
    modalCollectionName: () => modal().getByTestId('migrate-to-yml-collection-name'),
    pill: () => page.getByTestId('migrate-yml-pill'),
    migrateButton: () => modal().getByRole('button', { name: 'Migrate', exact: true }),
    cancelMigrationButton: () => modal().getByRole('button', { name: 'Cancel', exact: true }),
    exportBackupButton: () => page.getByTestId('export-collection-backup-button'),
    progress: () => page.getByTestId('migration-progress'),
    progressBar: () => page.getByTestId('migration-progress-bar'),
    progressLabel: () => page.getByTestId('migration-progress-label'),
    convertButton: () => page.getByTestId('migrate-collection-to-yml-button'),
    cancelledMessage: () => page.getByText('Migration cancelled'),
    missingRequestMessage: () => page.getByText('Request no longer exists'),
    draftsStep,
    draftsTitle: () => draftsStep().getByTestId('migration-drafts-title'),
    draftsSummary: () => draftsStep().getByTestId('migration-drafts-summary'),
    draftsItems: () => draftsStep().getByTestId('migration-drafts-item'),
    draftsGoToTab: (itemText: string) =>
      draftsStep().getByTestId('migration-drafts-item').filter({ hasText: itemText }).getByTestId('migration-drafts-go-to-tab'),
    draftsSaveAll: () => page.getByTestId('migration-drafts-save-all'),
    draftsDiscardAll: () => page.getByTestId('migration-drafts-discard-all'),
    draftsBack: () => page.getByTestId('migration-drafts-back'),
    draftsTransientRow,
    draftsTransientSave: (name: string) =>
      draftsTransientRow(name).getByTestId('migration-drafts-transient-save')
  };
};

/**
 * Opens the migration modal from the collection Overview tab. Assumes the collection
 * settings pane is reachable (collection row visible in the sidebar).
 */
export const openMigrateToYmlModalFromOverview = async (page: Page, collectionName: string) => {
  const locators = buildMigrateToYmlLocators(page);
  await buildSidebarLocators(page).collection(collectionName).click();
  await page.getByTestId('collection-settings-tab-overview').click();
  await locators.convertButton().click();
  await locators.modal().waitFor({ state: 'visible', timeout: 5000 });
};

/**
 * Opens the migration modal from the "Migrate to YML" pill in the collection header.
 * The pill only renders for bru collections that haven't dismissed it.
 */
export const openMigrateToYmlModalFromPill = async (page: Page) => {
  await test.step('Open migrate modal from the "Migrate to YML" pill', async () => {
    const locators = buildMigrateToYmlLocators(page);
    await locators.pill().click();
    await locators.modal().waitFor({ state: 'visible', timeout: 5000 });
  });
};

export const openCollectionOverview = async (page: Page, collectionName: string) => {
  await buildSidebarLocators(page).collection(collectionName).click();
  await page.getByTestId('collection-settings-tab-overview').click();
};

export const confirmMigration = async (page: Page) => {
  const locators = buildMigrateToYmlLocators(page);
  await locators.migrateButton().click();
};

/**
 * Click Migrate and wait for the "Unsaved changes" drafts step to appear. Use when
 * the collection is expected to have drafts so the migrate button routes to the
 * drafts-resolution view instead of starting migration.
 */
export const openMigrateDraftsStep = async (page: Page): Promise<Locator> => {
  const locators = buildMigrateToYmlLocators(page);
  await locators.migrateButton().click();
  await expect(locators.draftsStep()).toBeVisible({ timeout: 5000 });
  return locators.draftsStep();
};

/**
 * From the drafts step, resolve every draft by clicking "Save All / Save and
 * Migrate". Waits for the drafts step to close (i.e. migration has been kicked off).
 */
export const saveAllDraftsAndMigrate = async (page: Page) => {
  await test.step('Save all drafts and migrate', async () => {
    const locators = buildMigrateToYmlLocators(page);
    await locators.draftsSaveAll().click();
    await expect(locators.draftsStep()).toBeHidden({ timeout: 10000 });
  });
};

/**
 * From the drafts step, discard every draft and continue with migration. Waits for
 * the drafts step to close.
 */
export const discardAllDraftsAndMigrate = async (page: Page) => {
  await test.step('Discard all drafts and migrate', async () => {
    const locators = buildMigrateToYmlLocators(page);
    await locators.draftsDiscardAll().click();
    await expect(locators.draftsStep()).toBeHidden({ timeout: 10000 });
  });
};

/**
 * Clicks a drafts-step row's "Inspect tab" button, which only shows while the row is hovered.
 * A hover that lands while the modal is still sliding in ends up off the row once it settles,
 * so the hover and click are retried together.
 */
export const inspectDraftTab = async (page: Page, itemText: string) => {
  const locators = buildMigrateToYmlLocators(page);
  await expect(async () => {
    await locators.draftsItems().filter({ hasText: itemText }).hover();
    await locators.draftsGoToTab(itemText).click({ timeout: 1000 });
  }).toPass({ timeout: 5000 });
};

/**
 * Return to the migrate confirmation view from the drafts step.
 */
export const returnFromDraftsStep = async (page: Page) => {
  const locators = buildMigrateToYmlLocators(page);
  await locators.draftsBack().click();
  await locators.draftsStep().waitFor({ state: 'hidden', timeout: 5000 });
};

/**
 * Leaves the drafts step via Back, then cancels and closes the whole migrate modal
 * without migrating.
 */
export const cancelMigrationFromDraftsStep = async (page: Page) => {
  await test.step('Go back from the drafts step and cancel the migrate modal', async () => {
    const locators = buildMigrateToYmlLocators(page);
    await returnFromDraftsStep(page);
    await locators.cancelMigrationButton().click();
    await locators.modal().waitFor({ state: 'hidden' });
  });
};

/**
 * Bulk "Convert collections to YML" flow: the banner with the
 * "Convert to YML" button on the workspace overview and the modal it opens
 */
export const buildBulkMigrateToYmlLocators = (page: Page) => {
  const modal = () => page.getByTestId('bulk-migrate-to-yml-modal');
  const row = (collectionName: string) =>
    modal().locator(`[data-testid="bulk-migrate-row"][data-collection-name=${JSON.stringify(collectionName)}]`);

  return {
    banner: () => page.getByTestId('workspace-bru-format-banner'),
    openButton: () => page.getByTestId('workspace-convert-to-yml-button'),
    modal,
    modalTitle: () => modal().getByTestId('modal-title'),
    row,
    rows: () => modal().getByTestId('bulk-migrate-row'),
    rowCheckbox: (collectionName: string) => row(collectionName).getByTestId('bulk-migrate-row-checkbox'),
    rowError: (collectionName: string) => row(collectionName).getByTestId('bulk-migrate-row-error'),
    selectAll: () => modal().getByTestId('bulk-migrate-select-all'),
    ymlCount: () => modal().getByTestId('bulk-migrate-yml-count'),
    submitButton: () => page.getByTestId('bulk-migrate-to-yml-modal-submit-btn'),
    summary: () => modal().getByTestId('bulk-migrate-summary'),
    failureHint: () => modal().getByTestId('bulk-migrate-failure-hint'),
    retryButton: () => page.getByTestId('bulk-migrate-retry')
  };
};

/**
 * Opens the bulk convert modal from the workspace overview banner.
 */
export const openBulkMigrateToYmlModal = async (page: Page) => {
  await test.step('Open the bulk convert modal from the workspace overview', async () => {
    const locators = buildBulkMigrateToYmlLocators(page);
    await buildTitleBarLocators(page).homeButton().click();
    await locators.openButton().click();
    await locators.modal().waitFor({ state: 'visible' });
  });
};
