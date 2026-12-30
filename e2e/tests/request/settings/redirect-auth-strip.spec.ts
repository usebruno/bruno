import fs from 'fs';
import path from 'path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../../playwright';
import { selectResponsePaneTab, sendRequest, buildCommonLocators, createRequest, openRequest, openTimelineEntryNetworkLogs, selectRequestPaneTab } from '../../../pages';
import { cliOutput, runCLIAsync } from '../../../utils';

const STRIP_MESSAGE
  = 'Cross-origin redirect: stripping Authorization and Proxy-Authorization headers (proxy credentials from proxy settings are still sent).';

const expectStripMessageInTimeline = async (page: Page, present: boolean) => {
  const expectation = present ? 'logs' : 'does not log';
  await test.step(`Assert - Timeline ${expectation} the strip message`, async () => {
    const { timeline } = buildCommonLocators(page);
    await selectResponsePaneTab(page, 'Timeline');
    const entry = timeline.items().first();
    await timeline.itemHeader(entry).click();
    await timeline.networkButton(entry).click();

    const networkLogs = timeline.networkLogs(entry);
    await expect(networkLogs).toContainText(/Request completed in \d+ ms/);
    if (present) {
      await expect(networkLogs).toContainText(STRIP_MESSAGE);
    } else {
      await expect(networkLogs).not.toContainText(STRIP_MESSAGE);
    }
  });
};

test.describe('Redirect Authorization Stripping E2E Tests', () => {
  let locators: ReturnType<typeof buildCommonLocators>;

  test.beforeEach(async ({ pageWithUserData: page }) => {
    locators = buildCommonLocators(page);
  });

  test('TC-6443: Verify Authorization and Proxy-Authorization are not sent on a cross-origin redirect when Forward Authorization on Redirect is OFF', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await test.step('Arrange - Open collection and request', async () => {
      await expect(locators.sidebar.collection('settings-test')).toBeVisible();
      await locators.sidebar.collection('settings-test').click();
      await locators.sidebar.request('cross-origin-redirect-auth-strip').click();
    });

    await sendRequest(page);

    await test.step('Assert - Verify headers are stripped', async () => {
      const fullText = await locators.response.previewContainer().innerText();
      expect(fullText).not.toContain('"authorization":');
      expect(fullText).not.toContain('"proxy-authorization":');
    });

    await expectStripMessageInTimeline(page, true);

    await test.step('Cleanup - Close tab', async () => {
      await locators.tabs.closeTab('cross-origin-redirect-auth-strip').click({ force: true });
    });
  });

  test('TC-6445: Verify Authorization is sent on a cross-origin redirect when Forward Authorization on Redirect is ON', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await test.step('Arrange - Open collection and request', async () => {
      await expect(locators.sidebar.collection('settings-test')).toBeVisible();
      await locators.sidebar.collection('settings-test').click();
      await locators.sidebar.request('cross-origin-redirect-auth-forward').click();
    });

    await sendRequest(page);

    await test.step('Assert - Verify headers are preserved', async () => {
      const fullText = await locators.response.previewContainer().innerText();
      expect(fullText).toContain('"authorization": "Bearer token-test"');
      expect(fullText).toContain('"proxy-authorization": "Bearer proxy-test"');
    });

    await expectStripMessageInTimeline(page, false);

    await test.step('Cleanup - Close tab', async () => {
      await locators.tabs.closeTab('cross-origin-redirect-auth-forward').click({ force: true });
    });
  });

  test('TC-6461: Verify AWS Signature headers are not sent on a cross-origin redirect', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await test.step('Arrange - Open collection and request', async () => {
      await expect(locators.sidebar.collection('settings-test')).toBeVisible();
      await locators.sidebar.collection('settings-test').click();
      await locators.sidebar.request('cross-origin-redirect-awsv4-strip').click();
    });

    await sendRequest(page);

    await test.step('Assert - Verify AWS headers are stripped', async () => {
      const fullText = await locators.response.previewContainer().innerText();
      expect(fullText).not.toContain('"authorization":');
      expect(fullText).not.toContain('"x-amz-date":');
      expect(fullText).not.toContain('"x-amz-security-token":');
    });

    await test.step('Cleanup - Close tab', async () => {
      await locators.tabs.closeTab('cross-origin-redirect-awsv4-strip').click({ force: true });
    });
  });

  test('TC-6444: Verify Authorization is still sent on a same-origin redirect when Forward Authorization on Redirect is OFF', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await test.step('Arrange - Open collection and request', async () => {
      await expect(locators.sidebar.collection('settings-test')).toBeVisible();
      await locators.sidebar.collection('settings-test').click();
      await locators.sidebar.request('same-origin-redirect-auth').click();
    });

    await sendRequest(page);

    await test.step('Assert - Verify headers are still sent', async () => {
      const fullText = await locators.response.previewContainer().innerText();
      expect(fullText).toContain('"authorization": "Bearer token-test"');
      expect(fullText).toContain('"proxy-authorization": "Bearer proxy-test"');
    });

    await expectStripMessageInTimeline(page, false);

    await test.step('Cleanup - Close tab', async () => {
      await locators.tabs.closeTab('same-origin-redirect-auth').click({ force: true });
    });
  });

  test('TC-6449: Verify Timeline reports that auth headers were stripped on a cross-origin redirect', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await openRequest(page, 'settings-test', 'cross-origin-redirect-auth-strip');

    await sendRequest(page);

    const { timeline } = locators;
    const entry = timeline.items().first();
    const networkLogs = timeline.networkLogs(entry);

    await test.step('Verify timeline lists the 302 code and the redirect that followed it', async () => {
      await selectResponsePaneTab(page, 'Timeline');
      await openTimelineEntryNetworkLogs(page, entry);
      await expect(networkLogs).toContainText(/HTTP\/1\.1 302 Found[\s\S]*GET http:\/\/localhost:8081\/api\/redirect\/anything/);
    });

    await test.step('Verify timeline logs the relevant strip message for cross-origin redirects', async () => {
      await expect(networkLogs).toContainText(STRIP_MESSAGE);
    });
  });

  test('TC-6446: Verify a newly created HTTP request has Forward Authorization on Redirect off', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    await createRequest(page, 'forward-auth-default', 'settings-test');
    await selectRequestPaneTab(page, 'Settings');

    await test.step('Verify Forward Authorization on Redirect is off', async () => {
      await expect(locators.requestSettings.forwardAuthToggle()).toHaveAttribute('aria-checked', 'false');
    });
  });
});

test.describe('CLI Redirect Authorization Stripping E2E Tests', () => {
  test('TC-6453: Verify CLI does not forward Authorization on a cross-origin redirect when the request setting is off', { tag: '@sanity' }, async ({
    collectionFixturePath
  }) => {
    const collectionPath = path.join(collectionFixturePath!, 'requests-settings-bru');
    const outputPath = path.join(collectionPath, 'out.json');

    await test.step('Run the request with the CLI JSON reporter', async () => {
      const run = await runCLIAsync(collectionPath, `run cross-origin-redirect-auth-strip.bru --reporter-json "${outputPath}"`);
      expect(run.code, cliOutput(run)).toBe(0);
    });

    await test.step('Verify headers are stripped', async () => {
      const report = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
      const { headers } = report.results[0].response.data;
      expect(headers.host).toBe('localhost:8081');
      expect(headers).not.toHaveProperty('authorization');
      expect(headers).not.toHaveProperty('proxy-authorization');
    });
  });
});
