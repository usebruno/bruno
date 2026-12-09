import * as fs from 'fs';
import * as path from 'path';
import { test, expect, ElectronApplication } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, closeAllOpenTabs, dismissModalIfOpen, mockBrowseFiles, openCollectionFromDialog } from '../../../pages';
import {
  buildOpenCollectionModalLocators,
  closeOpenCollectionModal,
  pressOpenCollectionShortcut,
  showOpenCollectionModal
} from '../../../pages/open-collection-modal/shell';
import {
  buildChooseFolderLocators,
  chooseFolders,
  dropFolders,
  openListedCollection,
  selectListedCollections
} from '../../../pages/open-collection-modal/choose-folder';
import { initBruCollection } from '../../../utils';
import { writeZip } from '../import/helpers';

const chooseFolderShortcut = process.platform === 'darwin' ? '⇧ ⌘ O' : 'Ctrl+Shift+O';

test.describe('Choose folder', () => {
  let electronApp: ElectronApplication;

  test.beforeEach(async ({ pageWithUserData, reuseOrLaunchElectronApp }, testInfo) => {
    electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeOpenCollectionModal(page);
    await dismissModalIfOpen(page);
    await closeAllCollections(page);
    await test.step('Wait for the toasts to disappear', async () => {
      await expect(buildCommonLocators(page).toast.all()).toHaveCount(0);
    });
  });

  test('shows the start page from its menu item and lists the folder picked from its choose link', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await test.step('Make the folder picker pick the parent folder', async () => {
      await mockBrowseFiles(electronApp, [path.join(collectionFixturePath!, 'parent')]);
    });

    await showOpenCollectionModal(page, 'choose-folder');

    await test.step('Verify the start page, with the folder picker still closed', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Choose folder');
      await expect(chooseFolder.dropZone()).toContainText('Drop Bruno collection folders here');
      await expect(chooseFolder.dropZone()).toContainText('Bruno Collection folder has opencollection.yml or bruno.json at the root');
      await expect(chooseFolder.chooseLink()).toHaveText('choose folders');
      await expect(chooseFolder.shortcut()).toHaveText(chooseFolderShortcut);
      await expect(chooseFolder.list()).toHaveCount(0);
      await expect(openCollectionModal.note()).toHaveCount(0);
    });

    await test.step('Click the choose link', async () => {
      await chooseFolder.chooseLink().click();
    });

    await test.step('Verify the picked folder is listed', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });
  });

  test('opens a picked opencollection.yml collection folder right away', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'single')]);

    await test.step('Verify the collection opens and the modal closes', async () => {
      await expect(toast.byMessage('Collection added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Single Collection')).toBeVisible();
    });
  });

  test('opens a picked bruno.json collection folder right away', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'bruno-json')]);

    await test.step('Verify the collection opens and the modal closes', async () => {
      await expect(toast.byMessage('Collection added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Bruno JSON Collection')).toBeVisible();
    });
  });

  test('opens every picked collection folder at once', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [
      path.join(collectionFixturePath!, 'direct-one'),
      path.join(collectionFixturePath!, 'direct-two')
    ]);

    await test.step('Verify both collections open and the modal closes', async () => {
      await expect(toast.byMessage('Collections added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Direct One')).toBeVisible();
      await expect(sidebar.collection('Direct Two')).toBeVisible();
    });
  });

  test('lists the collections inside a picked folder that is not a collection', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const parentFolder = path.join(collectionFixturePath!, 'parent');

    await chooseFolders(page, electronApp, [parentFolder]);

    await test.step('Verify the header names the picked folder and its collection count', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Selected folder');
      await expect(openCollectionModal.root().getByText(/^2 collections found in .+parent$/)).toBeVisible();
      await expect(openCollectionModal.backButton()).toBeVisible();
    });

    await test.step('Verify the note offers to search the folder from My computer', async () => {
      await expect(openCollectionModal.note()).toContainText('Show this folder in My computer every time?');
      await expect(openCollectionModal.noteActionButton()).toHaveText('Add to search locations');
    });

    await test.step('Verify the list shows each collection with the folder it sits in', async () => {
      await expect(chooseFolder.searchInput()).toHaveAttribute('placeholder', 'Search 2 collections');
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
      await expect(chooseFolder.rowPath('Parent Alpha')).toHaveAttribute('title', path.join(parentFolder, 'alpha'));
      await expect(chooseFolder.rowPath('Parent Beta')).toHaveAttribute('title', path.join(parentFolder, 'nested', 'deep', 'beta'));
      await expect(chooseFolder.rowMeta('Parent Alpha')).toHaveText('');
      await expect(chooseFolder.rowMeta('Parent Beta')).toHaveText('');
    });

    await test.step('Verify nothing is ticked yet and there is no footer', async () => {
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).not.toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Beta')).not.toBeChecked();
      await expect(chooseFolder.selectAll()).not.toBeChecked();
      await expect(chooseFolder.openSelectedButton()).toHaveCount(0);
    });

    await test.step('Go back from the list', async () => {
      await openCollectionModal.backButton().click();
    });

    await test.step('Verify Choose folder shows its start page again', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Choose folder');
      await expect(chooseFolder.dropZone()).toBeVisible();
      await expect(chooseFolder.list()).toHaveCount(0);
      await expect(openCollectionModal.backButton()).toHaveCount(0);
    });
  });

  test('opens only the ticked collection from the list', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await selectListedCollections(page, ['Parent Alpha']);

    await test.step('Verify the footer offers to open one collection', async () => {
      await expect(chooseFolder.openSelectedButton()).toHaveText('Open 1 collection');
      await expect(chooseFolder.cancelButton()).toBeVisible();
    });

    await test.step('Open the ticked collection', async () => {
      await chooseFolder.openSelectedButton().click();
    });

    await test.step('Verify only Parent Alpha opens', async () => {
      await expect(toast.byMessage('Collection added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Parent Alpha')).toBeVisible();
      await expect(sidebar.collection('Parent Beta')).toHaveCount(0);
    });
  });

  test('ticks every listed collection with Select all and unticks them with it again', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await selectListedCollections(page, ['Parent Alpha']);

    await test.step('Verify Select all is partly ticked', async () => {
      await expect(chooseFolder.selectAll()).not.toBeChecked();
      await expect(chooseFolder.selectAll()).toHaveJSProperty('indeterminate', true);
    });

    await test.step('Tick Select all', async () => {
      await chooseFolder.selectAll().check();
    });

    await test.step('Verify both collections are ticked', async () => {
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Beta')).toBeChecked();
      await expect(chooseFolder.openSelectedButton()).toHaveText('Open 2 collections');
    });

    await test.step('Untick Select all', async () => {
      await chooseFolder.selectAll().uncheck();
    });

    await test.step('Verify nothing is ticked and the footer is gone', async () => {
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).not.toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Beta')).not.toBeChecked();
      await expect(chooseFolder.openSelectedButton()).toHaveCount(0);
    });
  });

  test('opens a single collection from the Open button on its row', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await openListedCollection(page, 'Parent Beta');

    await test.step('Verify only Parent Beta opens', async () => {
      await expect(toast.byMessage('Collection added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Parent Beta')).toBeVisible();
      await expect(sidebar.collection('Parent Alpha')).toHaveCount(0);
    });
  });

  test('filters the listed collections by the search text', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await test.step('Search for beta', async () => {
      await chooseFolder.searchInput().fill('beta');
    });

    await test.step('Verify only Parent Beta is listed', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Beta']);
    });

    await test.step('Search for gamma', async () => {
      await chooseFolder.searchInput().fill('gamma');
    });

    await test.step('Verify no collection matches', async () => {
      await expect(chooseFolder.noMatch()).toHaveText('No collection matches “gamma”');
      await expect(chooseFolder.rows()).toHaveCount(0);
    });

    await test.step('Clear the search', async () => {
      await chooseFolder.searchClear().click();
    });

    await test.step('Verify both collections are listed again', async () => {
      await expect(chooseFolder.searchInput()).toHaveValue('');
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });
  });

  test('lists an already open collection in its place and opens it with the others without opening it twice', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, tabs } = buildCommonLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const parentFolder = path.join(collectionFixturePath!, 'parent');

    await openCollectionFromDialog(page, electronApp, path.join(parentFolder, 'alpha'));

    await chooseFolders(page, electronApp, [parentFolder]);

    await test.step('Verify Parent Alpha keeps its place with an Open button and a checkbox', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
      await expect(chooseFolder.rowOpenButton('Parent Alpha')).toHaveText('Open');
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).toHaveCount(1);
    });

    await test.step('Tick Select all', async () => {
      await chooseFolder.selectAll().check();
    });

    await test.step('Verify both collections are ticked', async () => {
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Beta')).toBeChecked();
      await expect(chooseFolder.openSelectedButton()).toHaveText('Open 2 collections');
    });

    await test.step('Click "Open 2 collections"', async () => {
      await chooseFolder.openSelectedButton().click();
    });

    await test.step('Verify Parent Beta opens, Parent Alpha is not opened twice and its settings are shown', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Parent Beta')).toHaveCount(1);
      await expect(sidebar.collection('Parent Alpha')).toHaveCount(1);
      await expect(tabs.activeRequestTab()).toContainText('Collection');
    });
  });

  test('switches to an open collection when its folder is picked again', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { tabs, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const singleFolder = path.join(collectionFixturePath!, 'single');

    await openCollectionFromDialog(page, electronApp, singleFolder);

    await test.step('Close the collection settings tab the first open showed', async () => {
      await expect(tabs.collectionSettingsTab()).toBeVisible();
      await closeAllOpenTabs(page);
      await expect(tabs.collectionSettingsTab()).toHaveCount(0);
    });

    await chooseFolders(page, electronApp, [singleFolder]);

    await test.step('Verify the modal closes on the collection settings', async () => {
      await expect(toast.byMessage('Single Collection is already open')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(tabs.collectionSettingsTab()).toBeVisible();
      await expect(tabs.activeRequestTab()).toContainText('Collection');
    });
  });

  test('shows the collection settings without opening anything twice when every picked collection is already open', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, tabs, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const pickedFolders = [path.join(collectionFixturePath!, 'direct-one'), path.join(collectionFixturePath!, 'direct-two')];

    await openCollectionFromDialog(page, electronApp, pickedFolders);

    await test.step('Close the collection settings tab the first open showed', async () => {
      await expect(tabs.collectionSettingsTab()).toBeVisible();
      await closeAllOpenTabs(page);
      await expect(tabs.collectionSettingsTab()).toHaveCount(0);
    });

    await chooseFolders(page, electronApp, pickedFolders);

    await test.step('Verify the modal closes on the collection settings and nothing opens twice', async () => {
      await expect(toast.byMessage('Those collections are already open')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(tabs.collectionSettingsTab()).toBeVisible();
      await expect(tabs.activeRequestTab()).toContainText('Collection');
      await expect(sidebar.collection('Direct One')).toHaveCount(1);
      await expect(sidebar.collection('Direct Two')).toHaveCount(1);
    });
  });

  test('skips a picked folder that is not a collection and opens the rest', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [
      path.join(collectionFixturePath!, 'single'),
      path.join(collectionFixturePath!, 'not-a-collection')
    ]);

    await test.step('Verify the folder is skipped and the collection opens', async () => {
      await expect(toast.byMessage('not-a-collection isn’t a collection, so it was skipped.')).toBeVisible();
      await expect(toast.byMessage('Collection added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Single Collection')).toBeVisible();
    });
  });

  test('pre-ticks picked collection folders when the other picked folders hold more collections', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [
      path.join(collectionFixturePath!, 'single'),
      path.join(collectionFixturePath!, 'parent')
    ]);

    await test.step('Verify the note counts every collection found', async () => {
      await expect(openCollectionModal.note()).toContainText('Show these folders in My computer every time?');
    });

    await test.step('Verify only the picked collection folder is ticked', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta', 'Single Collection']);
      await expect(chooseFolder.rowCheckbox('Single Collection')).toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).not.toBeChecked();
      await expect(chooseFolder.rowCheckbox('Parent Beta')).not.toBeChecked();
      await expect(chooseFolder.openSelectedButton()).toHaveText('Open 1 collection');
    });
  });

  test('explains why a picked folder without collections does not open', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'not-a-collection')]);

    await test.step('Verify the note explains what a collection folder needs', async () => {
      await expect(openCollectionModal.note()).toContainText('not-a-collection isn’t a Bruno collection. A collection folder has a bruno.json or opencollection.yml at its top level.');
      await expect(openCollectionModal.noteActionButton()).toHaveCount(0);
      await expect(chooseFolder.dropZone()).toBeVisible();
    });

    await test.step('Dismiss the note', async () => {
      await openCollectionModal.noteDismissButton().click();
    });

    await test.step('Verify the note is gone', async () => {
      await expect(openCollectionModal.note()).toHaveCount(0);
      await expect(chooseFolder.dropZone()).toBeVisible();
    });
  });

  test('imports the export file found in a picked folder straight away', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { import: importLocators } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'postman-only')]);

    await test.step('Verify the export is ready to import', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(importLocators.locationModal()).toBeVisible();
      await expect(importLocators.locationModal()).toContainText('Postman Only Export');
    });
  });

  test('sends the export files found in a picked folder to bulk import', async ({ pageWithUserData: page, collectionFixturePath, createTmpDir }) => {
    const { import: importLocators } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const exportsFolder = await createTmpDir('choose-folder-exports');

    await test.step('Put two Postman exports in a folder', async () => {
      const postmanExport = fs.readFileSync(path.join(collectionFixturePath!, 'postman-only', 'export.postman_collection.json'), 'utf8');
      fs.writeFileSync(path.join(exportsFolder, 'orders.postman_collection.json'), postmanExport.replace('Postman Only Export', 'Orders Export'));
      fs.writeFileSync(path.join(exportsFolder, 'billing.postman_collection.json'), postmanExport.replace('Postman Only Export', 'Billing Export'));
    });

    await chooseFolders(page, electronApp, [exportsFolder]);

    await test.step('Verify both exports are ready to import together', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(importLocators.bulkModal()).toContainText('Orders Export');
      await expect(importLocators.bulkModal()).toContainText('Billing Export');
    });
  });

  test('offers to import a collection ZIP found in a picked folder', async ({ pageWithUserData: page, createTmpDir }) => {
    const { import: importLocators } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const zipFolder = await createTmpDir('choose-folder-zip');

    await test.step('Put a collection ZIP in a folder', async () => {
      writeZip(path.join(zipFolder, 'backup.zip'), { 'bruno.json': JSON.stringify({ version: '1', name: 'Zipped Collection', type: 'collection' }) });
    });

    await chooseFolders(page, electronApp, [zipFolder]);

    await test.step('Verify the note names the ZIP', async () => {
      await expect(openCollectionModal.note()).toContainText('isn’t a collection, but it has an importable file in it (backup.zip). That needs importing, not opening.');
      await expect(openCollectionModal.noteActionButton()).toHaveText('Import it');
    });

    await test.step('Click Import it', async () => {
      await openCollectionModal.noteActionButton().click();
    });

    await test.step('Verify the ZIP is ready to import', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(importLocators.locationModal()).toBeVisible();
    });
  });

  test('replaces the list with the folders picked from the Choose folder shortcut', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const parentFolder = path.join(collectionFixturePath!, 'parent');

    await chooseFolders(page, electronApp, [parentFolder]);

    await test.step('Verify the parent folder is listed', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });

    await test.step('Make the folder picker pick the nested folder', async () => {
      await mockBrowseFiles(electronApp, [path.join(parentFolder, 'nested')]);
    });

    await pressOpenCollectionShortcut(page, 'choose-folder');

    await test.step('Verify the new pick replaces the list', async () => {
      await expect(openCollectionModal.note()).toContainText('Show this folder in My computer every time?');
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Beta']);
    });
  });

  test('keeps the list and what was ticked when you leave Choose folder and come back', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await test.step('Verify the parent folder is listed', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });

    await selectListedCollections(page, ['Parent Alpha']);

    await test.step('Go to Import and back to Choose folder', async () => {
      await showOpenCollectionModal(page, 'import');
      await showOpenCollectionModal(page, 'choose-folder');
    });

    await test.step('Verify the list is still there with Parent Alpha ticked, without the note', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
      await expect(chooseFolder.rowCheckbox('Parent Alpha')).toBeChecked();
      await expect(openCollectionModal.note()).toHaveCount(0);
    });
  });

  test('lists the collections inside a folder dropped on the modal', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await showOpenCollectionModal(page, 'import');
    await dropFolders(page, [path.join(collectionFixturePath!, 'parent')]);

    await test.step('Verify the modal switches to Choose folder and lists the collections inside the dropped folder', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Selected folder');
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });
  });

  test('opens every collection folder dropped on the modal at once', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar, toast } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);

    await showOpenCollectionModal(page, 'choose-folder');
    await dropFolders(page, [path.join(collectionFixturePath!, 'direct-one'), path.join(collectionFixturePath!, 'direct-two')]);

    await test.step('Verify both collections open and the modal closes', async () => {
      await expect(toast.byMessage('Collections added to workspace')).toBeVisible();
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Direct One')).toBeVisible();
      await expect(sidebar.collection('Direct Two')).toBeVisible();
    });
  });

  test('starts from its start page when the modal is opened again', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await test.step('Verify the parent folder is listed', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Parent Alpha', 'Parent Beta']);
    });

    await closeOpenCollectionModal(page);
    await showOpenCollectionModal(page, 'choose-folder');

    await test.step('Verify Choose folder shows its start page without the earlier list', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Choose folder');
      await expect(chooseFolder.dropZone()).toBeVisible();
      await expect(chooseFolder.list()).toHaveCount(0);
    });
  });

  test('skips a collection whose config cannot be read and lists the rest', async ({ pageWithUserData: page, createTmpDir }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const parentFolder = await createTmpDir('choose-folder-broken-config');

    await test.step('Create a working collection and one whose bruno.json is not valid JSON', async () => {
      initBruCollection(path.join(parentFolder, 'working'), 'Working API');
      fs.mkdirSync(path.join(parentFolder, 'broken'), { recursive: true });
      fs.writeFileSync(path.join(parentFolder, 'broken', 'bruno.json'), '{ "name": ');
    });

    await chooseFolders(page, electronApp, [parentFolder]);

    await test.step('Verify only the working collection is listed and the note says one was skipped', async () => {
      await expect(chooseFolder.rowNames()).toHaveText(['Working API']);
      await expect(openCollectionModal.note()).toContainText('1 collection was skipped because its config can’t be read.');
    });
  });

  test('closes the modal without opening anything from Cancel', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { sidebar } = buildCommonLocators(page);
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);

    await chooseFolders(page, electronApp, [path.join(collectionFixturePath!, 'parent')]);

    await selectListedCollections(page, ['Parent Alpha']);

    await test.step('Click Cancel', async () => {
      await chooseFolder.cancelButton().click();
    });

    await test.step('Verify the modal closes and nothing opens', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(sidebar.collection('Parent Alpha')).toHaveCount(0);
      await expect(sidebar.collection('Parent Beta')).toHaveCount(0);
    });
  });
});
