import fs from 'fs';
import path from 'path';
import { test, expect, closeElectronApp } from '../../../playwright';
import {
  openCollection,
  openRequest,
  sendRequest,
  selectEnvironment,
  openEnvironmentConfigTab,
  setEnvironmentVariableValue,
  setEnvironmentVariableDescription,
  createEnvironment,
  addEnvironmentVariable,
  saveEnvironment,
  buildCommonLocators,
  waitForCollectionMount
} from '../../../pages';
import { waitForReadyPage } from '../../../utils';

const COLLECTION_NAME = 'env-description-churn';
const initUserDataPath = path.join(__dirname, 'init-user-data');
const fixturesPath = path.join(__dirname, 'fixtures', 'collections');

test.describe('YML environment description churn', () => {
  test('saving from Environment Settings, then a script-triggered persist, produces no description churn', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('userdata');
    const collectionPath = await createTmpDir('collections');
    await fs.promises.cp(fixturesPath, collectionPath, { recursive: true });

    const envFilePath = path.join(collectionPath, 'yml', 'environments', 'Local.yml');

    const app = await launchElectronApp({
      initUserDataPath,
      userDataPath,
      templateVars: { collectionPath }
    });

    try {
      const page = await waitForReadyPage(app);
      const locators = buildCommonLocators(page);

      await test.step('Open the collection and the Local environment in settings', async () => {
        await waitForCollectionMount(page, COLLECTION_NAME);
        await openCollection(page, COLLECTION_NAME);
        await selectEnvironment(page, 'Local', 'collection');
        await openEnvironmentConfigTab(page, 'collection');
        await expect(locators.environment.varRow('counter')).toBeVisible();
      });

      await test.step('Edit the description-less variable\'s value and save: the editor fills every row\'s description with "" first', async () => {
        await setEnvironmentVariableValue(page, 'counter', '5');
        await locators.environment.saveAll().click();
        await expect(page.getByText('Changes saved successfully')).toBeVisible({ timeout: 5000 });
        await expect.poll(() => fs.readFileSync(envFilePath, 'utf8'), { timeout: 5000 })
          .toMatch(/value:\s*["']?5["']?\s*$/m);
      });

      const afterEditorSave = fs.readFileSync(envFilePath, 'utf8');

      await test.step('On-disk file after the editor save: no description line for the description-less variable; the described one keeps its text', () => {
        expect(afterEditorSave).not.toContain('description: ""');
        expect(afterEditorSave).not.toContain('description: \'\'');
        expect(afterEditorSave).not.toContain('description: null');
        expect(afterEditorSave).toContain('description: API host');
        expect((afterEditorSave.match(/description:/g) || []).length).toBe(1);
      });

      await test.step('Open the "bump" request and send it: its post-response script persists counter via bru.setEnvVar', async () => {
        await openRequest(page, COLLECTION_NAME, 'bump', { persist: true });
        await sendRequest(page, 200);
        await expect.poll(() => fs.readFileSync(envFilePath, 'utf8'), { timeout: 5000 })
          .toMatch(/value:\s*["']?1["']?\s*$/m);
      });

      await test.step('On-disk file after the script runs: only the counter value line changed, no description lines were added or removed', () => {
        const afterScript = fs.readFileSync(envFilePath, 'utf8');

        expect(afterScript).toContain('description: API host');
        expect((afterScript.match(/description:/g) || []).length).toBe(1);
        expect(afterScript).not.toContain('description: ""');
        expect(afterScript).not.toContain('description: \'\'');
        expect(afterScript).not.toContain('description: null');

        const beforeLines = afterEditorSave.split('\n');
        const afterLines = afterScript.split('\n');
        expect(afterLines).toHaveLength(beforeLines.length);

        const changedLines = afterLines.filter((line, index) => line !== beforeLines[index]);
        expect(changedLines).toEqual([expect.stringMatching(/^\s*value:\s*["']?1["']?$/)]);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test('creating a new environment leaves no description for a variable the user never described', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('userdata');
    const collectionPath = await createTmpDir('collections');
    await fs.promises.cp(fixturesPath, collectionPath, { recursive: true });

    const newEnvFilePath = path.join(collectionPath, 'yml', 'environments', 'Fresh.yml');

    const app = await launchElectronApp({
      initUserDataPath,
      userDataPath,
      templateVars: { collectionPath }
    });

    try {
      const page = await waitForReadyPage(app);

      await test.step('Open the collection and create a new environment', async () => {
        await waitForCollectionMount(page, COLLECTION_NAME);
        await openCollection(page, COLLECTION_NAME);
        await createEnvironment(page, 'Fresh', 'collection');
      });

      await test.step('Add a described variable and a description-less one, then save', async () => {
        await addEnvironmentVariable(page, { name: 'host', value: 'localhost' });
        await setEnvironmentVariableDescription(page, 'host', 'Local host');
        await addEnvironmentVariable(page, { name: 'port', value: '8080' });
        await saveEnvironment(page);
        await expect.poll(() => fs.existsSync(newEnvFilePath), { timeout: 5000 }).toBe(true);
      });

      await test.step('On-disk file: the description-less variable has no description line; the described one keeps its text', async () => {
        await expect.poll(() => fs.readFileSync(newEnvFilePath, 'utf8'), { timeout: 5000 })
          .toContain('name: port');

        const content = fs.readFileSync(newEnvFilePath, 'utf8');
        expect(content).not.toContain('description: ""');
        expect(content).not.toContain('description: \'\'');
        expect(content).not.toContain('description: null');
        expect(content).toContain('description: Local host');
        expect((content.match(/description:/g) || []).length).toBe(1);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
