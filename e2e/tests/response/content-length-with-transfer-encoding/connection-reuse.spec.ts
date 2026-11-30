import path from 'path';
import { closeElectronApp, expect, test } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';
import { launchWithCollection, sendAndReadConnection } from './helpers';

const SEQUENCE = ['connection-normal', 'connection-normal', 'connection-both-headers', 'connection-normal', 'connection-normal'];

test.describe('Connection after a response with both Content-Length and Transfer-Encoding', () => {
  test('opens a new connection for every send when SSL session caching is off (default)', async ({ launchElectronApp, createTmpDir }) => {
    const { app, page } = await launchWithCollection({ launchElectronApp, createTmpDir });
    try {
      const connections: number[] = [];
      let lastRequestNumber = 0;
      for (const requestName of SEQUENCE) {
        const report = await sendAndReadConnection(page, requestName, lastRequestNumber);
        connections.push(report.connection);
        lastRequestNumber = report.request;
      }

      await test.step('Every send used its own connection', async () => {
        expect(new Set(connections).size).toBe(SEQUENCE.length);
      });

      await test.step('The response with both headers was read and shows the warning', async () => {
        const { sidebar, response } = buildCommonLocators(page);
        await sidebar.request('connection-both-headers').click();
        await expect(response.statusCode()).toContainText('200');
        await expect(response.contentLengthWithTransferEncodingWarning()).toBeVisible();
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test('closes the connection after a response with both headers when SSL session caching is on', async ({ launchElectronApp, createTmpDir }) => {
    const { app, page } = await launchWithCollection(
      { launchElectronApp, createTmpDir },
      { initUserDataPath: path.join(__dirname, 'init-user-data-ssl-session-cache') }
    );
    try {
      const connections: number[] = [];
      let lastRequestNumber = 0;
      for (const requestName of SEQUENCE) {
        const report = await sendAndReadConnection(page, requestName, lastRequestNumber);
        connections.push(report.connection);
        lastRequestNumber = report.request;
      }
      const [first, second, bothHeaders, afterBothHeaders, last] = connections;

      await test.step('Normal responses reuse the connection, including for the response with both headers', async () => {
        expect(second).toBe(first);
        expect(bothHeaders).toBe(first);
      });

      await test.step('The send after the response with both headers opens a new connection', async () => {
        expect(afterBothHeaders).not.toBe(bothHeaders);
      });

      await test.step('The new connection is then reused as normal', async () => {
        expect(last).toBe(afterBothHeaders);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
