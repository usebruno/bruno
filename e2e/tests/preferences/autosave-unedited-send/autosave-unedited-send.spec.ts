import fs from 'fs';
import path from 'path';
import { test, expect } from '../../../playwright';
import { openRequest, sendRequestAndWaitForResponse } from '../../../pages';

const COLLECTION_NAME = 'autosave-unedited-send';
const AUTOSAVE_INTERVAL_MS = 500;
const ONE_HOUR_MS = 60 * 60 * 1000;

test.describe('Autosave with an unedited request', () => {
  test('sending the request does not rewrite its file', async ({ pageWithUserData: page, collectionFixturePath }) => {
    const requestFilePath = path.join(collectionFixturePath!, 'ping.bru');
    const originalContent = fs.readFileSync(requestFilePath, 'utf-8');
    const backdated = new Date(Date.now() - ONE_HOUR_MS);
    fs.utimesSync(requestFilePath, backdated, backdated);
    const mtimeBeforeSend = fs.statSync(requestFilePath).mtimeMs;

    await test.step('Open the request without editing it', async () => {
      await openRequest(page, COLLECTION_NAME, 'ping');
    });

    await test.step('Send the request', async () => {
      await sendRequestAndWaitForResponse(page, 200);
    });

    await test.step('File is untouched after the autosave interval elapses', async () => {
      await page.waitForTimeout(AUTOSAVE_INTERVAL_MS * 4);

      expect(fs.statSync(requestFilePath).mtimeMs).toBe(mtimeBeforeSend);
      expect(fs.readFileSync(requestFilePath, 'utf-8')).toBe(originalContent);
    });
  });
});
