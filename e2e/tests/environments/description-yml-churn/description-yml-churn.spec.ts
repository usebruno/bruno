import fs from 'fs';
import path from 'path';
import { test, expect } from '../../../playwright';
import {
  openCollection,
  openRequest,
  sendRequest,
  selectEnvironment,
  openEnvironmentConfigTab,
  setEnvironmentVariableValue,
  buildCommonLocators,
  waitForCollectionMount
} from '../../../pages';

const COLLECTION_NAME = 'env-description-churn';

test.describe('YML environment description churn', () => {
  test('saving from Environment Settings, then a script-triggered persist, produces no description churn', async ({
    pageWithUserData: page,
    collectionFixturePath
  }) => {
    const envFilePath = path.join(collectionFixturePath!, 'yml', 'environments', 'Local.yml');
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
  });
});
