import fs from 'fs';
import path from 'path';
import { test, expect } from '../../../playwright';
import {
  openCollection,
  setEnvironmentVariableDescription,
  createEnvironment,
  addEnvironmentVariable,
  saveEnvironment,
  buildCommonLocators,
  waitForCollectionMount
} from '../../../pages';

const COLLECTION_NAME = 'env-description-churn';

test.describe('YML environment description churn', () => {
  test('creating a new environment leaves no description for a variable the user never described', async ({
    pageWithUserData: page,
    collectionFixturePath
  }) => {
    const newEnvFilePath = path.join(collectionFixturePath!, 'yml', 'environments', 'Fresh.yml');
    const locators = buildCommonLocators(page);

    await test.step('Open the collection and create a new environment', async () => {
      await waitForCollectionMount(page, COLLECTION_NAME);
      await openCollection(page, COLLECTION_NAME);
      await createEnvironment(page, 'Fresh', 'collection');
    });

    await test.step('Add a described variable and a description-less one, then save', async () => {
      await addEnvironmentVariable(page, { name: 'host', value: 'localhost' });
      await setEnvironmentVariableDescription(page, 'host', 'Local host');
      await expect(locators.environment.varRowDescriptionEditor('host')).toContainText('Local host');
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
  });
});
