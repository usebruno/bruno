import * as fs from 'fs';
import * as path from 'path';
import yaml from 'js-yaml';
import { test, expect, closeElectronApp, waitForReadyPage, ElectronApplication, Page } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';
import { buildTitleBarLocators } from '../../../pages/app-shell/title-bar';
import { buildOpenCollectionModalLocators } from '../../../pages/open-collection-modal/shell';
import { buildChooseFolderLocators, chooseFolders } from '../../../pages/open-collection-modal/choose-folder';
import { selectImportFiles } from '../../../pages/open-collection-modal/import-page';
import { mockBrowseFiles } from '../../../pages/request/body';
import { buildImportWorkspaceModalLocators, createWorkspaceZip } from '../../../pages/workspace/import-workspace';

const writeCollection = (collectionPath: string, name: string) => {
  fs.mkdirSync(collectionPath, { recursive: true });
  fs.writeFileSync(path.join(collectionPath, 'opencollection.yml'), yaml.dump({ opencollection: '1.0.0', info: { name } }));
};

const writeWorkspace = (folderPath: string, workspaceName: string, collections: { name: string; path: string }[] = []) => {
  fs.mkdirSync(folderPath, { recursive: true });
  fs.writeFileSync(path.join(folderPath, 'workspace.yml'), yaml.dump({
    opencollection: '1.0.0',
    info: { name: workspaceName, type: 'workspace' },
    collections,
    specs: [],
    docs: ''
  }));
  return folderPath;
};

test.describe('Open collection modal: workspace folders and exports', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeEach(async ({ launchElectronApp, createTmpDir }) => {
    app = await launchElectronApp({ userDataPath: await createTmpDir('workspace-folders-user-data') });
    page = await waitForReadyPage(app);
  });

  test.afterEach(async () => {
    await closeElectronApp(app);
  });

  test('lists the collections inside a picked workspace folder and opens it as a workspace', async ({ createTmpDir }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const { sidebar } = buildCommonLocators(page);
    const tmpDir = await createTmpDir('workspace-folder');
    const workspacePath = path.join(tmpDir, 'Petstore');
    const authPath = path.join(tmpDir, 'Shared', 'Auth');

    await test.step('Make a workspace folder with a collection it names, one it does not name, and named ones outside it or gone', async () => {
      writeCollection(path.join(workspacePath, 'collections', 'Orders'), 'Orders');
      writeCollection(path.join(workspacePath, 'old', 'Billing copy'), 'Billing copy');
      writeCollection(authPath, 'Auth');
      writeWorkspace(workspacePath, 'Petstore APIs', [
        { name: 'Orders', path: 'collections/Orders' },
        { name: 'Auth', path: authPath },
        { name: 'Gone', path: 'collections/Gone' }
      ]);
    });

    await chooseFolders(page, app, [workspacePath]);

    await test.step('Verify the note offers the workspace above the collections inside its folder', async () => {
      await expect(openCollectionModal.note()).toContainText('These collections are part of the Petstore workspace.');
      await expect(openCollectionModal.noteActionButton()).toHaveText('Open as workspace');
      await expect(chooseFolder.rows()).toHaveCount(2);
      await expect(chooseFolder.row('Orders')).toBeVisible();
      await expect(chooseFolder.row('Billing copy')).toBeVisible();
      await expect(chooseFolder.row('Auth')).toHaveCount(0);
    });

    await test.step('Click Open as workspace', async () => {
      await openCollectionModal.noteActionButton().click();
    });

    await test.step('Verify the workspace is open with the collections its workspace.yml names', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(buildTitleBarLocators(page).activeWorkspaceName()).toHaveText('Petstore APIs');
      await expect(sidebar.collection('Orders')).toBeVisible();
      await expect(sidebar.collection('Auth')).toBeVisible();
      await expect(sidebar.collection('Billing copy')).toHaveCount(0);
    });
  });

  test('offers to open a picked workspace folder without collections', async ({ createTmpDir }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const workspacePath = writeWorkspace(path.join(await createTmpDir('empty-workspace-folder'), 'Team Workspace'), 'Team Workspace');

    await chooseFolders(page, app, [workspacePath]);

    await test.step('Verify the selected folder page says no collections were found and the note says the folder is a workspace', async () => {
      await expect(openCollectionModal.pageTitle()).toHaveText('Selected folder');
      await expect(chooseFolder.emptyStateTitle()).toHaveText('No collections found in this folder');
      await expect(chooseFolder.dropZone()).toHaveCount(0);
      await expect(openCollectionModal.note()).toContainText('Team Workspace is a Bruno workspace, not a collection.');
      await expect(openCollectionModal.noteActionButton()).toHaveText('Open workspace');
    });

    await test.step('Click Open workspace', async () => {
      await openCollectionModal.noteActionButton().click();
    });

    await test.step('Verify the workspace is open', async () => {
      await expect(openCollectionModal.root()).toBeHidden();
      await expect(buildTitleBarLocators(page).activeWorkspaceName()).toHaveText('Team Workspace');
    });
  });

  test('goes back to the drop zone once the note of a picked workspace without collections is gone', async ({ createTmpDir }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const workspacePath = writeWorkspace(path.join(await createTmpDir('empty-workspace-note'), 'Team Workspace'), 'Team Workspace');

    await chooseFolders(page, app, [workspacePath]);

    await test.step('Dismiss the note', async () => {
      await expect(chooseFolder.emptyStateTitle()).toHaveText('No collections found in this folder');
      await openCollectionModal.noteDismissButton().click();
    });

    await test.step('Verify the drop zone is back with focus on choose folders', async () => {
      await expect(chooseFolder.emptyState()).toHaveCount(0);
      await expect(chooseFolder.dropZone()).toBeVisible();
      await expect(chooseFolder.chooseLink()).toBeFocused();
    });

    await chooseFolders(page, app, [workspacePath]);

    await test.step('Go to Recents and back to Choose folder', async () => {
      await expect(chooseFolder.emptyStateTitle()).toBeVisible();
      await openCollectionModal.menuItem('recents').click();
      await openCollectionModal.menuItem('choose-folder').click();
    });

    await test.step('Verify the drop zone is back', async () => {
      await expect(chooseFolder.emptyState()).toHaveCount(0);
      await expect(chooseFolder.dropZone()).toBeVisible();
    });
  });

  test('lists the collections inside picked workspace folders with the other picks, without calling an empty workspace skipped', async ({ createTmpDir }) => {
    const openCollectionModal = buildOpenCollectionModalLocators(page);
    const chooseFolder = buildChooseFolderLocators(page);
    const tmpDir = await createTmpDir('several-workspace-folders');
    const petstorePath = path.join(tmpDir, 'Petstore');
    const teamPath = path.join(tmpDir, 'Team Workspace');
    const apiPath = path.join(tmpDir, 'Api');

    await test.step('Make a workspace with a collection inside it, an empty workspace and a collection', async () => {
      writeCollection(path.join(petstorePath, 'collections', 'Orders'), 'Orders');
      writeWorkspace(petstorePath, 'Petstore APIs', [{ name: 'Orders', path: 'collections/Orders' }]);
      writeWorkspace(teamPath, 'Team Workspace');
      writeCollection(apiPath, 'Api');
    });

    await chooseFolders(page, app, [petstorePath, teamPath, apiPath]);

    await test.step('Verify the list has the collection inside the workspace and the picked collection, with neither selected', async () => {
      await expect(chooseFolder.rows()).toHaveCount(2);
      await expect(chooseFolder.rowCheckbox('Api')).not.toBeChecked();
      await expect(chooseFolder.rowCheckbox('Orders')).not.toBeChecked();
    });

    await test.step('Verify the note offers the folders as search locations without calling a folder skipped', async () => {
      await expect(openCollectionModal.note()).toContainText('Show these folders in My computer tab every time?');
      await expect(openCollectionModal.note()).not.toContainText('skipped');
      await expect(openCollectionModal.noteActionButton()).toHaveText('Add to search locations');
    });

    await test.step('Hover "these folders" and verify it names the workspace folder and the picked collection', async () => {
      await openCollectionModal.noteFolders().hover();
      await expect(openCollectionModal.noteFolderNames()).toHaveText(/^Petstore\s+Api$/);
    });
  });

  test('hands a workspace export zip on Import to the Import Workspace dialog', async ({ createTmpDir }) => {
    const { toast } = buildCommonLocators(page);
    const importWorkspace = buildImportWorkspaceModalLocators(page);
    const zipPath = createWorkspaceZip(await createTmpDir('workspace-zip'), 'Zipped WS');
    const extractLocation = await createTmpDir('workspace-zip-location');

    await selectImportFiles(page, [zipPath]);

    await test.step('Verify the Import Workspace dialog opens with the zip selected', async () => {
      await expect(buildOpenCollectionModalLocators(page).root()).toBeHidden();
      await expect(importWorkspace.selectedFileName('Zipped WS.zip')).toBeVisible();
    });

    await test.step('Choose where to put the workspace and import it', async () => {
      await mockBrowseFiles(app, [extractLocation]);
      await importWorkspace.locationInput().click();
      await expect(importWorkspace.locationInput()).toHaveValue(extractLocation);
      await importWorkspace.importButton().click();
    });

    await test.step('Verify the workspace is imported and open', async () => {
      await expect(toast.byMessage('Workspace imported successfully!')).toBeVisible();
      await expect(buildTitleBarLocators(page).activeWorkspaceName()).toHaveText('Zipped WS');
    });
  });

  test('says a workspace.yml file on Import is not a collection', async ({ createTmpDir }) => {
    const { import: importLocators, toast } = buildCommonLocators(page);
    const workspacePath = writeWorkspace(path.join(await createTmpDir('workspace-file'), 'Petstore'), 'Petstore APIs');
    const errorToast = toast.byMessage('This is a Bruno workspace file, not a collection. Choose its folder to open the workspace.');

    await selectImportFiles(page, [path.join(workspacePath, 'workspace.yml')]);

    await test.step('Verify the error and that nothing is imported', async () => {
      await expect(errorToast).toBeVisible();
      await expect(buildOpenCollectionModalLocators(page).pageView('import')).toBeVisible();
      await expect(importLocators.locationModal()).toBeHidden();
    });
  });
});
