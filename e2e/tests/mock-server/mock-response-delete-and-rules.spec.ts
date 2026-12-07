import path from 'path';
import fs from 'fs';
import { test, expect, closeElectronApp } from '../../playwright';
import { waitForReadyPage } from '../../utils';
import {
  buildMockServerLocators,
  createMockServerFromSpecFile,
  openMockServerFromSidebar
} from '../../pages';

const PREFERENCES = JSON.stringify({
  preferences: {
    onboarding: { hasLaunchedBefore: true, hasSeenWelcomeModal: true }
  }
});

const SPEC_FIXTURE = path.resolve(__dirname, '..', 'import', 'openapi', 'fixtures', 'openapi-comprehensive.yaml');
const SERVER_NAME = 'Response Actions Mock';
const RESPONSE_NAME = 'Get user by ID (200 User retrieved successfully)';

test.describe('Mock response tab', () => {
  test('explains rules when there are none and asks before deleting the response', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(60000);

    const userDataPath = await createTmpDir('mock-response-actions');
    fs.writeFileSync(path.join(userDataPath, 'preferences.json'), PREFERENCES);
    const specPath = path.join(await createTmpDir('mock-response-actions-spec'), 'users.yaml');
    fs.copyFileSync(SPEC_FIXTURE, specPath);

    const app = await launchElectronApp({ userDataPath });

    try {
      const page = await waitForReadyPage(app);
      const ms = buildMockServerLocators(page);

      await createMockServerFromSpecFile(page, app, SERVER_NAME, specPath);

      await test.step('The dashboard shows the linked spec file path under its source', async () => {
        await expect(ms.sourcePath()).toHaveText(`Path: ${specPath}`);
      });

      await test.step('Open a generated mock response', async () => {
        await ms.tabResponses().click();
        await ms.responseOpenBtn(RESPONSE_NAME).click();
        await expect(ms.responseTitle()).toHaveText(RESPONSE_NAME);
      });

      await test.step('A response without rules explains them and offers Add Rule and Learn more', async () => {
        await expect(ms.rulesEmptyState()).toContainText('No rules yet');
        await expect(ms.rulesAddBtn()).toBeVisible();
        await expect(ms.rulesLearnMore()).toBeVisible();
      });

      await test.step('Outside edit mode the demo request and try actions are offered', async () => {
        await expect(ms.demoRequestTab()).toBeVisible();
        await expect(ms.tryStartServerBtn()).toBeVisible();
        await expect(ms.tryOptionsBtn()).toBeVisible();
      });

      await test.step('Add Rule switches to editing, which hides the demo request and try actions', async () => {
        await ms.rulesAddBtn().click();
        await expect(ms.rulesTable()).toBeVisible();
        await expect(ms.rulesEmptyState()).toHaveCount(0);
        await expect(ms.demoRequestTab()).toHaveCount(0);
        await expect(ms.tryStartServerBtn()).toHaveCount(0);
        await expect(ms.tryOptionsBtn()).toHaveCount(0);
        await ms.responseCancelBtn().click();
        await expect(ms.rulesEmptyState()).toBeVisible();
        await expect(ms.demoRequestTab()).toBeVisible();
      });

      await test.step('Delete asks for confirmation, and Cancel keeps the response', async () => {
        await ms.responseDeleteBtn().click();
        await expect(ms.deleteResponseModal()).toContainText(RESPONSE_NAME);
        await ms.deleteResponseCancel().click();
        await expect(ms.deleteResponseModal()).toHaveCount(0);
        await expect(ms.responseTitle()).toHaveText(RESPONSE_NAME);
      });

      await test.step('Confirming deletes the response and closes its tab', async () => {
        await ms.responseDeleteBtn().click();
        await ms.deleteResponseSubmit().click();
        await expect(ms.deleteResponseModal()).toHaveCount(0);
        await expect(ms.responseTitle()).toHaveCount(0);
      });

      await test.step('The response is gone from the mock server', async () => {
        await openMockServerFromSidebar(page, SERVER_NAME);
        await ms.tabResponses().click();
        await expect(ms.responseOpenBtn('Get user by ID (404)')).toBeVisible();
        await expect(ms.responseOpenBtn(RESPONSE_NAME)).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
