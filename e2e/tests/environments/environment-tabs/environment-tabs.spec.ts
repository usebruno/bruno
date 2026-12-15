import { Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { expect, test } from '../../../playwright';
import {
  addRowToActiveTab,
  closeAllCollections,
  createEnvironment,
  deleteAllGlobalEnvironments,
  importCollection,
  openCollection,
  saveEnvironment,
  buildCommonLocators
} from '../../../pages';

const envLocators = (page: Page) => buildCommonLocators(page).environment;

// Mirrors DUPLICATE_SECRET_NAMES_ERROR in packages/bruno-app/src/utils/environments.js.
const DUPLICATE_SECRET_TOAST = 'Duplicate secret names are not allowed';
const toastByMessage = (page: Page, message: string) => buildCommonLocators(page).toast.byMessage(message);
const varErrors = (page: Page) => envLocators(page).varErrors();
const varRowError = (page: Page, name: string) => envLocators(page).varRowError(name);
const varNameInput = (page: Page, name: string) => envLocators(page).varRow(name).last().getByTestId('env-var-name-input');
const varNameInputAt = (page: Page, name: string, index: number) =>
  envLocators(page).varRow(name).nth(index).getByTestId('env-var-name-input');

const fillNewRowName = async (page: Page, name: string) => {
  await expect(envLocators(page).addRowNameInput()).toHaveValue('');
  await envLocators(page).addRowNameInput().fill(name);
};

const variablesTab = (page: Page) => envLocators(page).variablesTab();
const secretsTab = (page: Page) => envLocators(page).secretsTab();
const collectionEnvTab = (page: Page) => envLocators(page).collectionEnvTab();
const varRow = (page: Page, name: string) => envLocators(page).varRow(name);
const varRowValueLine = (page: Page, name: string) => envLocators(page).varRowValueLine(name);
const saveTab = (page: Page) => envLocators(page).saveTab();
const searchInputLocator = (page: Page) => envLocators(page).searchInput();
const tabDraftIcon = (page: Page) => page.locator('.request-tab.active').getByTestId('tab-draft-icon');
const tabCount = (page: Page, tab: string) => envLocators(page).tabCount(tab);

const searchEnv = async (page: Page, query: string) => {
  const input = searchInputLocator(page);
  if ((await input.count()) === 0) {
    await envLocators(page).searchAction().click();
    await input.waitFor({ state: 'visible' });
  }
  await input.fill(query);
};

const resetSearch = async (page: Page) => {
  const input = searchInputLocator(page);
  if ((await input.count()) === 0) return;
  await input.fill('');
  await input.blur();
  await input.waitFor({ state: 'detached' });
};

const deleteRow = async (page: Page, name: string) => {
  await varRow(page, name).locator('button:has(.icon-tabler-trash)').click();
};

const collectionFile = path.join(__dirname, '..', 'create-environment', 'fixtures', 'bruno-collection.json');

test.describe('Environment Variables / Secrets tab separation', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('keeps variables and secrets on their own tabs', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-tabs'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Tab Separation Env', 'collection');

    await test.step('Add a variable on the Variables tab', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await test.step('Add a secret on the Secrets tab', async () => {
      await secretsTab(page).click();
      await expect(secretsTab(page)).toHaveClass(/active/);

      await expect(varRow(page, 'host')).toHaveCount(0);

      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(varRow(page, 'apiToken')).toBeVisible();
    });

    await test.step('Variables tab shows only the variable, not the secret', async () => {
      await variablesTab(page).click();
      await expect(variablesTab(page)).toHaveClass(/active/);
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
    });
  });

  test('Secret value does not carry its reveal-eye toggle onto the Variables tab', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-eye-toggle'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Eye Toggle Env', 'collection');

    await test.step('Add a secret on the Secrets tab; its reveal-eye toggle is shown there', async () => {
      await secretsTab(page).click();
      await expect(secretsTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(envLocators(page).varRowEyeToggle('apiToken')).toBeVisible();
    });

    await test.step('Switching to the Variables tab hides the secret and its reveal-eye toggle', async () => {
      await variablesTab(page).click();
      await expect(variablesTab(page)).toHaveClass(/active/);
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
      await expect(page.getByTestId('secret-reveal-toggle')).toHaveCount(0);
    });
  });

  test('saves variables and secrets independently and persists both', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-save'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Independent Save Env', 'collection');

    await test.step('Add and save a variable on the Variables tab', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await saveTab(page).click();
      // newest toast: the two back-to-back saves can briefly show two identical toasts
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Add and save a secret on the Secrets tab', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Saving the Secrets tab did not wipe the saved variable', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);

      await secretsTab(page).click();
      await expect(varRow(page, 'apiToken')).toBeVisible();
      await expect(varRow(page, 'host')).toHaveCount(0);
    });
  });

  test('per-tab Save on the Secrets tab keeps unsaved Variables edits', async ({ page, createTmpDir }) => {
    const collectionDir = await createTmpDir('var-unsaved-secret-save');
    await importCollection(page, collectionFile, collectionDir, {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Unsaved Var Env', 'collection');

    await test.step('Add a variable on the Variables tab without saving', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await test.step('Add a secret and save it with the per-tab Save button', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('The unsaved variable survived the Secrets save', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRowValueLine(page, 'host')).toHaveText('https://echo.usebruno.com');
      // The variable is still unsaved, so the draft indicator must remain.
      await expect(tabDraftIcon(page)).toBeVisible();
    });

    await test.step('Saving the Variables tab now persists the variable', async () => {
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(varRowValueLine(page, 'host')).toHaveText('https://echo.usebruno.com');
      // Everything is saved now, so the draft indicator must clear.
      await expect(tabDraftIcon(page)).not.toBeVisible();
    });
  });

  test('the unsaved indicator appears only on the tab with unsaved edits', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-per-tab-dot'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Per-Tab Dot Env', 'collection');

    await test.step('No count or unsaved marker before anything is edited', async () => {
      await expect(tabCount(page, 'variables')).toHaveCount(0);
      await expect(tabCount(page, 'secrets')).toHaveCount(0);
    });

    await test.step('Editing the Variables tab marks only Variables unsaved', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
      await expect(tabCount(page, 'secrets')).toHaveCount(0);
    });

    await test.step('Editing the Secrets tab marks it unsaved without clearing Variables', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).toHaveClass(/unsaved/);
      // The Variables tab still has its unsaved row, so its marker must remain.
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
    });

    await test.step('Saving the Secrets tab clears only its unsaved marker', async () => {
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      // The saved count survives the save; only the unsaved marker clears.
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).not.toHaveClass(/unsaved/);
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
    });

    await test.step('Saving the Variables tab clears the last unsaved marker', async () => {
      await variablesTab(page).click();
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).not.toHaveClass(/unsaved/);
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).not.toHaveClass(/unsaved/);
    });
  });

  test('common save icon persists both variables and secrets at once', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-save-all'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Save All Env', 'collection');

    await test.step('Add a variable on the Variables tab without saving', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    });

    await test.step('Add a secret on the Secrets tab without saving', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    });

    await test.step('The environment tab shows the unsaved-changes dot while drafts exist', async () => {
      await expect(tabDraftIcon(page)).toBeVisible();
    });

    await test.step('The common save icon saves both tabs in a single click', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Both the variable and the secret are persisted on their tabs', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);

      await secretsTab(page).click();
      await expect(varRow(page, 'apiToken')).toBeVisible();
      await expect(varRow(page, 'host')).toHaveCount(0);
    });

    await test.step('The unsaved-changes dot is gone once both tabs are saved', async () => {
      await expect(tabDraftIcon(page)).not.toBeVisible();
    });

    await test.step('A second save reports nothing to save, proving both were committed', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('No changes to save')).toBeVisible();
    });
  });

  test('search is scoped to the active tab', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-search'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Search Scope Env', 'collection');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await test.step('Searching the Variables tab never surfaces the secret', async () => {
      await variablesTab(page).click();
      await searchEnv(page, 'host');
      await expect(varRow(page, 'host')).toBeVisible();

      await searchEnv(page, 'apiToken');
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
      await expect(page.getByText('No results found')).toBeVisible();
    });

    await test.step('Searching the Secrets tab never surfaces the variable', async () => {
      await secretsTab(page).click();
      await searchEnv(page, 'apiToken');
      await expect(varRow(page, 'apiToken')).toBeVisible();

      await searchEnv(page, 'host');
      await expect(varRow(page, 'host')).toHaveCount(0);
      await expect(page.getByText('No results found')).toBeVisible();
    });

    await resetSearch(page);
    await variablesTab(page).click();
    await resetSearch(page);
  });

  test('search input value persists per tab and does not leak across tabs', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-search-persist'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Search Persist Env', 'collection');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    const searchInput = searchInputLocator(page);

    await test.step('Type a search on the Variables tab', async () => {
      await variablesTab(page).click();
      await searchEnv(page, 'host');
      await expect(searchInput).toHaveValue('host');
    });

    await test.step('Switching to the Secrets tab does not carry the Variables search over', async () => {
      await secretsTab(page).click();
      // Secrets keeps its own (still-empty, collapsed) search state — the Variables
      // query must not appear on the Secrets tab.
      await expect(searchInput).toHaveCount(0);
    });

    await test.step('The Secrets tab keeps its own independent search', async () => {
      await searchEnv(page, 'apiToken');
      await expect(searchInput).toHaveValue('apiToken');
    });

    await test.step('Returning to the Variables tab restores its original search', async () => {
      await variablesTab(page).click();
      await expect(searchInput).toHaveValue('host');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    // Reset both tabs' search (clear text + collapse) so neither the query nor the
    // expanded flag persists in Redux into later tests.
    await resetSearch(page);
    await secretsTab(page).click();
    await resetSearch(page);
    await variablesTab(page).click();
  });

  test('deleting on one tab leaves the other tab untouched', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-delete'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Delete Scope Env', 'collection');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await test.step('Delete the secret on the Secrets tab', async () => {
      await deleteRow(page, 'apiToken');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
    });

    await test.step('The variable on the Variables tab is untouched', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
    });
  });

  test('a secret keeps its own value when a plain variable shares its name', async ({
    page,
    createTmpDir
  }) => {
    const ENV_NAME = 'Collision Env';
    const SHARED_KEY = 'token';
    const PLAIN_VALUE = 'plain-variable-value';
    const SECRET_VALUE = 'super-secret-value-98765';

    const collectionDir = await createTmpDir('var-secret-name-collision');
    await importCollection(page, collectionFile, collectionDir, {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, ENV_NAME, 'collection');

    await test.step('Add a plain variable and a secret that share the name `token`', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, SHARED_KEY, PLAIN_VALUE);
      await expect(varRowValueLine(page, SHARED_KEY)).toHaveText(PLAIN_VALUE);

      await secretsTab(page).click();
      await addRowToActiveTab(page, SHARED_KEY, SECRET_VALUE);
      await expect(varRow(page, SHARED_KEY)).toBeVisible();
    });

    await test.step('Save both tabs at once', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('The secret still reveals its own value (not blanked)', async () => {
      await secretsTab(page).click();
      await expect(varRow(page, SHARED_KEY)).toBeVisible();
      await envLocators(page).varRowEyeToggle(SHARED_KEY).click();
      await expect(envLocators(page).varRowValueEditor(SHARED_KEY)).toContainText(SECRET_VALUE);
    });

    await test.step('The plain variable kept its own value (not overwritten by the secret)', async () => {
      await variablesTab(page).click();
      await expect(varRowValueLine(page, SHARED_KEY)).toHaveText(PLAIN_VALUE);
    });
  });

  test('blocks saving two secrets that share a name', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('secret-duplicate-name'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Duplicate Secret Env', 'collection');

    await test.step('Add two secrets with the same name on the Secrets tab', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'first-value');
      // A second row reusing the name a duplicate is defined by its name, so only the name is filled.
      await fillNewRowName(page, 'apiToken');
    });

    await test.step('Both colliding rows are flagged inline', async () => {
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
    });

    await test.step('A third row with the same name flags all three', async () => {
      await fillNewRowName(page, 'apiToken');
      await expect(varRowError(page, 'apiToken')).toHaveCount(3);
    });

    await test.step('Saving is blocked with a duplicate-name error', async () => {
      await saveEnvironment(page);
      await expect(toastByMessage(page, DUPLICATE_SECRET_TOAST)).toBeVisible();
    });

    await test.step('Renaming one twin away keeps the surviving collision flagged', async () => {
      await varNameInputAt(page, 'apiToken', 1).fill('apiTokenStaging');
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
      await expect(varRowError(page, 'apiTokenStaging')).toHaveCount(0);
    });

    await test.step('Renaming the rest to unique names clears the error and lets it save', async () => {
      await varNameInput(page, 'apiToken').fill('apiTokenBackup');
      await expect(varErrors(page)).toHaveCount(0);
      await saveEnvironment(page);
      await expect(toastByMessage(page, 'Changes saved successfully').last()).toBeVisible();
    });

    // The twin below was saved and never typed into since, so this also covers a collision surfacing
    // on a row Formik has not marked touched.
    await test.step('Renaming an existing key into a name a row below already holds flags both', async () => {
      await varNameInput(page, 'apiTokenStaging').fill('apiTokenBackup');
      await expect(varRowError(page, 'apiTokenBackup')).toHaveCount(2);
    });
  });

  test('flags a collision that arrives from the environment file, with nothing typed', async ({ page, createTmpDir }) => {
    const collectionDir = await createTmpDir('secret-preexisting-duplicate');
    await importCollection(page, collectionFile, collectionDir, {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Preexisting Dup Env', 'collection');

    await test.step('Save a single secret so the environment file exists', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'first-value');
      await saveEnvironment(page);
      await expect(toastByMessage(page, 'Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Rewrite the file so it carries two secrets under one name', async () => {
      fs.writeFileSync(
        path.join(collectionDir, 'test_collection', 'environments', 'Preexisting Dup Env.yml'),
        'name: Preexisting Dup Env\n\nvariables:\n  - secret: true\n    name: apiToken\n  - secret: true\n    name: apiToken\n'
      );
      await expect(varRow(page, 'apiToken')).toHaveCount(2);
    });

    await test.step('Both rows are flagged without any interaction', async () => {
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
    });

    // An untouched editor has nothing to save, so reach the save gate through an unrelated edit —
    // the pre-existing collision must still block it, matching what the rows already show.
    await test.step('An unrelated edit cannot be saved while the collision stands', async () => {
      await addRowToActiveTab(page, 'apiTokenExtra', 'another-value');
      await saveEnvironment(page);
      await expect(toastByMessage(page, DUPLICATE_SECRET_TOAST)).toBeVisible();
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
      await expect(varRowError(page, 'apiTokenExtra')).toHaveCount(0);
    });
  });

  test('warns about duplicate enabled names on the Variables tab without blocking save', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('variable-duplicate-name'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Duplicate Variable Env', 'collection');

    const duplicateWarnings = envLocators(page).varDuplicateWarnings();
    await test.step('Add two variables with the same name on the Variables tab', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, 'host', 'first-value');
      await fillNewRowName(page, 'host');
      await expect(varRow(page, 'host')).toHaveCount(2);
      await expect(duplicateWarnings).toHaveCount(2);
    });

    await test.step('Only warn while both variables are enabled', async () => {
      const secondCheckbox = envLocators(page).varRowEnabledCheckbox('host').last();
      await secondCheckbox.uncheck();
      await expect(duplicateWarnings).toHaveCount(0);
      await secondCheckbox.check();
      await expect(duplicateWarnings).toHaveCount(2);
    });

    await test.step('No duplicate-name error is shown and the save succeeds', async () => {
      await expect(varErrors(page)).toHaveCount(0);
      await saveEnvironment(page);
      await expect(toastByMessage(page, 'Changes saved successfully').last()).toBeVisible();
    });
  });

  test('keeps unsaved variable and secret drafts after navigating to the collection overview and back', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('var-secret-draft-persist'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Draft Persist Env', 'collection');

    await test.step('Add an unsaved variable on the Variables tab', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await test.step('Add an unsaved secret on the Secrets tab', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(varRow(page, 'apiToken')).toBeVisible();
    });

    await test.step('Navigate to the collection overview, then back to the environment tab', async () => {
      // Env-var edits are written to the draft on a 300ms debounce, and the editor unmounts when its
      // tab loses focus — wait for the draft to commit before navigating away (mirrors the snapshot suite).
      await expect(tabDraftIcon(page)).toBeVisible();
      await page.waitForTimeout(500);

      await openCollection(page, 'test_collection');
      await collectionEnvTab(page).click();
    });

    await test.step('The unsaved variable draft is restored on the Variables tab', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
    });

    await test.step('The unsaved secret draft is restored on the Secrets tab', async () => {
      await secretsTab(page).click();
      await expect(varRow(page, 'apiToken')).toBeVisible();
      await expect(varRow(page, 'host')).toHaveCount(0);
    });
  });
});

test.describe('Global Environment Variables / Secrets tab separation', () => {
  test.afterEach(async ({ page }) => {
    await deleteAllGlobalEnvironments(page);
    await closeAllCollections(page);
  });

  test('keeps variables and secrets on their own tabs', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-tabs'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Tab Separation Env', 'global');

    await test.step('Add a variable on the Variables tab', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await test.step('Add a secret on the Secrets tab', async () => {
      await secretsTab(page).click();
      await expect(secretsTab(page)).toHaveClass(/active/);

      await expect(varRow(page, 'host')).toHaveCount(0);

      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(varRow(page, 'apiToken')).toBeVisible();
    });

    await test.step('Variables tab shows only the variable, not the secret', async () => {
      await variablesTab(page).click();
      await expect(variablesTab(page)).toHaveClass(/active/);
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
    });
  });

  test('saves variables and secrets independently and persists both', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-save'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Independent Save Env', 'global');

    await test.step('Add and save a variable on the Variables tab', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await saveTab(page).click();
      // newest toast: the two back-to-back saves can briefly show two identical toasts
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Add and save a secret on the Secrets tab', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Saving the Secrets tab did not wipe the saved variable', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);

      await secretsTab(page).click();
      await expect(varRow(page, 'apiToken')).toBeVisible();
      await expect(varRow(page, 'host')).toHaveCount(0);
    });
  });

  test('per-tab Save on the Secrets tab keeps unsaved Variables edits', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-unsaved-secret-save'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Unsaved Var Env', 'global');

    await test.step('Add a variable on the Variables tab without saving', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await test.step('Add a secret and save it with the per-tab Save button', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('The unsaved variable survived the Secrets save', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRowValueLine(page, 'host')).toHaveText('https://echo.usebruno.com');
      // The variable is still unsaved, so the draft indicator must remain.
      await expect(tabDraftIcon(page)).toBeVisible();
    });

    await test.step('Saving the Variables tab now persists the variable', async () => {
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(varRowValueLine(page, 'host')).toHaveText('https://echo.usebruno.com');
      // Everything is saved now, so the draft indicator must clear.
      await expect(tabDraftIcon(page)).not.toBeVisible();
    });
  });

  test('the unsaved indicator appears only on the tab with unsaved edits', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-per-tab-dot'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Per-Tab Dot Env', 'global');

    await test.step('No count or unsaved marker before anything is edited', async () => {
      await expect(tabCount(page, 'variables')).toHaveCount(0);
      await expect(tabCount(page, 'secrets')).toHaveCount(0);
    });

    await test.step('Editing the Variables tab marks only Variables unsaved', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
      await expect(tabCount(page, 'secrets')).toHaveCount(0);
    });

    await test.step('Editing the Secrets tab marks it unsaved without clearing Variables', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).toHaveClass(/unsaved/);
      // The Variables tab still has its unsaved row, so its marker must remain.
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
    });

    await test.step('Saving the Secrets tab clears only its unsaved marker', async () => {
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      // The saved count survives the save; only the unsaved marker clears.
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).not.toHaveClass(/unsaved/);
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).toHaveClass(/unsaved/);
    });

    await test.step('Saving the Variables tab clears the last unsaved marker', async () => {
      await variablesTab(page).click();
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(tabCount(page, 'variables')).toHaveText('1');
      await expect(tabCount(page, 'variables')).not.toHaveClass(/unsaved/);
      await expect(tabCount(page, 'secrets')).toHaveText('1');
      await expect(tabCount(page, 'secrets')).not.toHaveClass(/unsaved/);
    });
  });

  test('common save icon persists both variables and secrets at once', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-save-all'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Save All Env', 'global');

    await test.step('Add a variable on the Variables tab without saving', async () => {
      await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    });

    await test.step('Add a secret on the Secrets tab without saving', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    });

    await test.step('The environment tab shows the unsaved-changes dot while drafts exist', async () => {
      await expect(tabDraftIcon(page)).toBeVisible();
    });

    await test.step('The common save icon saves both tabs in a single click', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('Both the variable and the secret are persisted on their tabs', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);

      await secretsTab(page).click();
      await expect(varRow(page, 'apiToken')).toBeVisible();
      await expect(varRow(page, 'host')).toHaveCount(0);
    });

    await test.step('The unsaved-changes dot is gone once both tabs are saved', async () => {
      await expect(tabDraftIcon(page)).not.toBeVisible();
    });

    await test.step('A second save reports nothing to save, proving both were committed', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('No changes to save')).toBeVisible();
    });
  });

  test('search is scoped to the active tab', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-search'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Search Scope Env', 'global');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await test.step('Searching the Variables tab never surfaces the secret', async () => {
      await variablesTab(page).click();
      await searchEnv(page, 'host');
      await expect(varRow(page, 'host')).toBeVisible();

      await searchEnv(page, 'apiToken');
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
      await expect(page.getByText('No results found')).toBeVisible();
    });

    await test.step('Searching the Secrets tab never surfaces the variable', async () => {
      await secretsTab(page).click();
      await searchEnv(page, 'apiToken');
      await expect(varRow(page, 'apiToken')).toBeVisible();

      await searchEnv(page, 'host');
      await expect(varRow(page, 'host')).toHaveCount(0);
      await expect(page.getByText('No results found')).toBeVisible();
    });

    await resetSearch(page);
    await variablesTab(page).click();
    await resetSearch(page);
  });

  test('search input value persists per tab and does not leak across tabs', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-search-persist'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Search Persist Env', 'global');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    const searchInput = searchInputLocator(page);

    await test.step('Type a search on the Variables tab', async () => {
      await variablesTab(page).click();
      await searchEnv(page, 'host');
      await expect(searchInput).toHaveValue('host');
    });

    await test.step('Switching to the Secrets tab does not carry the Variables search over', async () => {
      await secretsTab(page).click();
      // Secrets keeps its own (still-empty, collapsed) search state — the Variables
      // query must not appear on the Secrets tab.
      await expect(searchInput).toHaveCount(0);
    });

    await test.step('The Secrets tab keeps its own independent search', async () => {
      await searchEnv(page, 'apiToken');
      await expect(searchInput).toHaveValue('apiToken');
    });

    await test.step('Returning to the Variables tab restores its original search', async () => {
      await variablesTab(page).click();
      await expect(searchInput).toHaveValue('host');
      await expect(varRow(page, 'host')).toBeVisible();
    });

    await resetSearch(page);
    await secretsTab(page).click();
    await resetSearch(page);
    await variablesTab(page).click();
  });

  test('deleting on one tab leaves the other tab untouched', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-delete'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Delete Scope Env', 'global');

    await addRowToActiveTab(page, 'host', 'https://echo.usebruno.com');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await secretsTab(page).click();
    await addRowToActiveTab(page, 'apiToken', 'super-secret-token-12345');
    await saveTab(page).click();
    await expect(page.getByText('Changes saved successfully').last()).toBeVisible();

    await test.step('Delete the secret on the Secrets tab', async () => {
      await deleteRow(page, 'apiToken');
      await saveTab(page).click();
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
      await expect(varRow(page, 'apiToken')).toHaveCount(0);
    });

    await test.step('The variable on the Variables tab is untouched', async () => {
      await variablesTab(page).click();
      await expect(varRow(page, 'host')).toBeVisible();
    });
  });

  test('a secret keeps its own value when a plain variable shares its name', async ({
    page,
    createTmpDir
  }) => {
    const ENV_NAME = 'Global Collision Env';
    const SHARED_KEY = 'token';
    const PLAIN_VALUE = 'plain-variable-value';
    const SECRET_VALUE = 'super-secret-value-98765';

    await importCollection(page, collectionFile, await createTmpDir('global-var-secret-name-collision'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, ENV_NAME, 'global');

    await test.step('Add a plain variable and a secret that share the name `token`', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, SHARED_KEY, PLAIN_VALUE);
      await expect(varRowValueLine(page, SHARED_KEY)).toHaveText(PLAIN_VALUE);

      await secretsTab(page).click();
      await addRowToActiveTab(page, SHARED_KEY, SECRET_VALUE);
      await expect(varRow(page, SHARED_KEY)).toBeVisible();
    });

    await test.step('Save both tabs at once', async () => {
      await saveEnvironment(page);
      await expect(page.getByText('Changes saved successfully').last()).toBeVisible();
    });

    await test.step('The secret still reveals its own value (not blanked)', async () => {
      await secretsTab(page).click();
      await expect(varRow(page, SHARED_KEY)).toBeVisible();
      await envLocators(page).varRowEyeToggle(SHARED_KEY).click();
      await expect(envLocators(page).varRowValueEditor(SHARED_KEY)).toContainText(SECRET_VALUE);
    });

    await test.step('The plain variable kept its own value (not overwritten by the secret)', async () => {
      await variablesTab(page).click();
      await expect(varRowValueLine(page, SHARED_KEY)).toHaveText(PLAIN_VALUE);
    });
  });

  test('blocks saving two secrets that share a name', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-secret-duplicate-name'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Duplicate Secret Env', 'global');

    await test.step('Add two secrets with the same name on the Secrets tab', async () => {
      await secretsTab(page).click();
      await addRowToActiveTab(page, 'apiToken', 'first-value');
      // A second row reusing the name a duplicate is defined by its name, so only the name is filled.
      await fillNewRowName(page, 'apiToken');
    });

    await test.step('Both colliding rows are flagged inline', async () => {
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
    });

    await test.step('A third row with the same name flags all three', async () => {
      await fillNewRowName(page, 'apiToken');
      await expect(varRowError(page, 'apiToken')).toHaveCount(3);
    });

    await test.step('Saving is blocked with a duplicate-name error', async () => {
      await saveEnvironment(page);
      await expect(toastByMessage(page, DUPLICATE_SECRET_TOAST)).toBeVisible();
    });

    await test.step('Renaming one twin away keeps the surviving collision flagged', async () => {
      await varNameInputAt(page, 'apiToken', 1).fill('apiTokenStaging');
      await expect(varRowError(page, 'apiToken')).toHaveCount(2);
      await expect(varRowError(page, 'apiTokenStaging')).toHaveCount(0);
    });

    await test.step('Renaming the rest to unique names clears the error and lets it save', async () => {
      await varNameInput(page, 'apiToken').fill('apiTokenBackup');
      await expect(varErrors(page)).toHaveCount(0);
      await saveEnvironment(page);
      await expect(toastByMessage(page, 'Changes saved successfully').last()).toBeVisible();
    });

    // The twin below was saved and never typed into since, so this also covers a collision surfacing
    // on a row Formik has not marked touched.
    await test.step('Renaming an existing key into a name a row below already holds flags both', async () => {
      await varNameInput(page, 'apiTokenStaging').fill('apiTokenBackup');
      await expect(varRowError(page, 'apiTokenBackup')).toHaveCount(2);
    });
  });

  test('warns about duplicate enabled names on the Variables tab without blocking save', async ({ page, createTmpDir }) => {
    await importCollection(page, collectionFile, await createTmpDir('global-variable-duplicate-name'), {
      expectedCollectionName: 'test_collection'
    });

    await createEnvironment(page, 'Global Duplicate Variable Env', 'global');

    await test.step('Add two variables with the same name on the Variables tab', async () => {
      await expect(variablesTab(page)).toHaveClass(/active/);
      await addRowToActiveTab(page, 'host', 'first-value');
      await fillNewRowName(page, 'host');
      await expect(varRow(page, 'host')).toHaveCount(2);
      await expect(envLocators(page).varDuplicateWarnings()).toHaveCount(2);
    });

    await test.step('No duplicate-name error is shown and the save succeeds', async () => {
      await expect(varErrors(page)).toHaveCount(0);
      await saveEnvironment(page);
      await expect(toastByMessage(page, 'Changes saved successfully').last()).toBeVisible();
    });
  });
});
