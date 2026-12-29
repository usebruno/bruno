import * as fs from 'fs';
import * as path from 'path';
import { test, expect, type Page } from '../../../playwright';
import {
  buildRunnerLocators,
  getRunnerResultCounts,
  openRequest,
  runCollection,
  selectEnvironment,
  sendRequestAndWaitForResponse,
  setCollectionHttpVersion,
  setHttpVersionPreference,
  setSandboxMode,
  type HttpVersionPreference
} from '../../../pages';
import { waitForReadyPage } from '../../../utils';
import { startTestbed, stopTestbed, type Testbed } from './testbed';

const COLLECTION = 'http2-testbed';
const TOTAL_REQUESTS = 82;
const initUserDataPath = path.join(__dirname, 'init-user-data');
const collectionPath = path.join(__dirname, '..', 'collection');
const PROTOCOL_CHECK_FIXTURE = path.join(__dirname, 'fixtures', 'protocol-check');

// Each environment holds the protocol the testbed should report for its HTTP version.
const MODES: { environment: string; httpVersion: HttpVersionPreference }[] = [
  { environment: 'http1', httpVersion: '1.1' },
  { environment: 'auto', httpVersion: 'auto' },
  { environment: 'http2', httpVersion: '2' }
];

// Names of the requests that failed a test or got no response, so a failure says which ones.
const getFailedRequestNames = async (page: Page) => {
  const failed = buildRunnerLocators(page).resultItems().filter({ has: page.locator('.test-failure, .danger') });
  const names = await failed.locator('div.flex').first().allInnerTexts();
  return names.map((name) => name.trim());
};

const runAndExpectAllPassed = async (page: Page) => {
  await runCollection(page, COLLECTION);
  const counts = await getRunnerResultCounts(page);
  expect(await getFailedRequestNames(page), 'failed requests').toEqual([]);
  expect(counts).toEqual({ totalRequests: TOTAL_REQUESTS, passed: TOTAL_REQUESTS, failed: 0, skipped: 0 });
};

test.describe.serial('HTTP version against the HTTP/2 testbed', () => {
  let testbed: Testbed;

  test.beforeAll(async () => {
    testbed = await startTestbed();
  });

  test.afterAll(async () => {
    await stopTestbed(testbed);
  });

  for (const { environment, httpVersion } of MODES) {
    test(`all requests pass with the HTTP version preference set to ${httpVersion}`, async ({ launchElectronApp }) => {
      test.setTimeout(4 * 60 * 1000);
      const app = await launchElectronApp({ initUserDataPath, templateVars: { httpVersion, collectionPath } });
      const page = await waitForReadyPage(app);

      await setSandboxMode(page, COLLECTION, 'safe');
      await selectEnvironment(page, environment, 'collection');
      await runAndExpectAllPassed(page);
    });
  }

  test('HTTP version changed in Preferences applies to the next run', async ({ launchElectronApp }) => {
    test.setTimeout(4 * 60 * 1000);
    const app = await launchElectronApp({ initUserDataPath, templateVars: { httpVersion: '1.1', collectionPath } });
    const page = await waitForReadyPage(app);

    await setSandboxMode(page, COLLECTION, 'safe');
    await selectEnvironment(page, 'http2', 'collection');
    await setHttpVersionPreference(page, '2');
    await runAndExpectAllPassed(page);
  });

  // The collection's HTTP version wins over the app preference.
  const OVERRIDES: { preference: HttpVersionPreference; collection: string; protocol: string }[] = [
    { preference: 'auto', collection: 'HTTP/1.1', protocol: '1.1' },
    { preference: '1.1', collection: 'HTTP/2', protocol: '2.0' }
  ];

  for (const { preference, collection, protocol } of OVERRIDES) {
    test(`collection HTTP version ${collection} overrides the ${preference} preference`, async ({ launchElectronApp, createTmpDir }) => {
      // Saving collection settings rewrites opencollection.yml, so work on a copy.
      const copyPath = await createTmpDir('http2-protocol-check');
      await fs.promises.cp(PROTOCOL_CHECK_FIXTURE, copyPath, { recursive: true });
      const app = await launchElectronApp({ initUserDataPath, templateVars: { httpVersion: preference, collectionPath: copyPath } });
      const page = await waitForReadyPage(app);

      await setSandboxMode(page, 'http2-protocol-check', 'safe');
      await setCollectionHttpVersion(page, 'http2-protocol-check', collection);
      await openRequest(page, 'http2-protocol-check', 'Protocol');
      await sendRequestAndWaitForResponse(page, 200);
      await expect(page.getByTestId('response-pane')).toContainText(`"protocol": "${protocol}"`);
    });
  }
});
