import net from 'net';
import path from 'path';
import { test, expect, closeElectronApp } from '../../playwright';
import { createMockServerFromCollection, startMockServer } from '../../pages';
import { cliOutput, runCLIAsync, waitForReadyPage } from '../../utils';

const COLLECTION_NAME = 'mock-server-other-collection';
const SERVER_NAME = 'App Run Server';
const initUserDataPath = path.join(__dirname, 'init-user-data');

const findFreePort = () => new Promise<number>((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as net.AddressInfo;
    server.close(() => resolve(port));
  });
});

const homeEnv = (homePath: string) => ({ HOME: homePath, USERPROFILE: homePath, SNAP_REAL_HOME: homePath });

test.describe('Mock server run records', () => {
  test('a mock started in the app is listed by the CLI, left running by it, and kept on localhost', async ({ launchElectronApp, createTmpDir, collectionFixturePath }) => {
    const homePath = await createTmpDir('mock-run-record-home');
    const env = homeEnv(homePath);
    const app = await launchElectronApp({ initUserDataPath, templateVars: { collectionPath: collectionFixturePath as string }, dotEnv: env });

    const readStatus = async () => {
      const result = await runCLIAsync(homePath, 'mock status --json', env);
      expect(result.code, cliOutput(result)).toBe(0);
      return JSON.parse(result.stdout);
    };

    try {
      const page = await waitForReadyPage(app);

      const port = await test.step('Start a mock server in the app', async () => {
        await createMockServerFromCollection(page, COLLECTION_NAME, SERVER_NAME, String(await findFreePort()));
        return Number(await startMockServer(page));
      });

      const mockFile = await test.step('bru mock status lists it as started by the app', async () => {
        const status = await readStatus();
        expect(status).toEqual([expect.objectContaining({
          name: SERVER_NAME,
          port,
          host: '127.0.0.1',
          url: `http://127.0.0.1:${port}`,
          pid: app.process().pid,
          startedBy: 'app'
        })]);
        return status[0].mockFile as string;
      });

      await test.step('bru mock stop leaves it running for the app to stop', async () => {
        const stopped = await runCLIAsync(homePath, `mock stop "${SERVER_NAME}"`, env);
        expect(stopped.code, cliOutput(stopped)).toBe(255);
        expect(stopped.stdout).toContain('is running in the Bruno app; stop it there');
        expect((await fetch(`http://127.0.0.1:${port}/`)).status).toEqual(expect.any(Number));
      });

      await test.step('bru mock run of the same mock is refused and names the app', async () => {
        const secondRun = await runCLIAsync(homePath, `mock run "${mockFile}" --port ${await findFreePort()}`, env);
        expect(secondRun.code, cliOutput(secondRun)).toBe(17);
        expect(secondRun.stderr).toContain(`Mock server "${SERVER_NAME}" is already running (Bruno app, port ${port}).`);
      });

      await test.step('A start request asking for all interfaces still listens on localhost only', async () => {
        const restarted = await page.evaluate(async ({ serverName, collectionPath, workspacePath, port }) => {
          const [mockServerUid] = await window.ipcRenderer.invoke('renderer:mock-server-get-running');
          return window.ipcRenderer.invoke('renderer:mock-server-start', {
            mockServerUid,
            serverName,
            sourceType: 'collection',
            collectionPath,
            workspacePath,
            port,
            host: '0.0.0.0'
          });
        }, {
          serverName: SERVER_NAME,
          collectionPath: `${collectionFixturePath}/${COLLECTION_NAME}`,
          workspacePath: path.dirname(path.dirname(mockFile)),
          port
        });
        expect(restarted.success, JSON.stringify(restarted)).toBe(true);

        expect(await readStatus()).toEqual([expect.objectContaining({ name: SERVER_NAME, port, host: '127.0.0.1', startedBy: 'app' })]);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
