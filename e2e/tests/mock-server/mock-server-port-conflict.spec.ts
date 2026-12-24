import net from 'net';
import { test, expect } from '../../playwright';
import {
  buildMockServerLocators,
  createMockServerFromCollection,
  enterCreateModalPort,
  openCreateMockServerModal,
  openMockServerFromSidebar,
  startMockServer,
  stopMockServer
} from '../../pages';

const COLLECTION_NAME = 'mock-server-other-collection';
const HOLDER_SERVER_NAME = 'Port Holder Server';

const listenOnFreePort = () => new Promise<net.Server>((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server));
});

const closeServer = (server: net.Server) => new Promise<void>((resolve) => server.close(() => resolve()));

const findFreePort = async () => {
  const server = await listenOnFreePort();
  const { port } = server.address() as net.AddressInfo;
  await closeServer(server);
  return port;
};

test.describe('Mock server port conflicts', () => {
  test('says another program holds the port in the create modal', async ({ pageWithUserData: page }) => {
    const ms = buildMockServerLocators(page);
    const blocker = await listenOnFreePort();
    const port = (blocker.address() as net.AddressInfo).port;

    try {
      await test.step('Enter a port held by a program outside Bruno', async () => {
        await openCreateMockServerModal(page);
        await ms.sourceManualRadio().click();
        await ms.nameInput().fill('Port Conflict Server');
        await enterCreateModalPort(page, port);
      });

      await test.step('The port field says another program uses the port', async () => {
        await expect(ms.createModalMessage(`Port ${port} is already in use by another program.`)).toBeVisible();
      });
    } finally {
      await closeServer(blocker);
      await ms.modalCancel().click();
    }
  });

  test('names the running mock server that holds the port in the create modal', async ({ pageWithUserData: page }) => {
    const ms = buildMockServerLocators(page);

    const port = await test.step('Start a mock server', async () => {
      await createMockServerFromCollection(page, COLLECTION_NAME, HOLDER_SERVER_NAME, String(await findFreePort()));
      return Number(await startMockServer(page));
    });

    try {
      await test.step('Enter the running mock server\'s port for a new mock server', async () => {
        await openCreateMockServerModal(page);
        await ms.sourceManualRadio().click();
        await ms.nameInput().fill('Second Server');
        await enterCreateModalPort(page, port);
      });

      await test.step('The port field names the mock server that holds the port', async () => {
        await expect(ms.createModalMessage(`Port ${port} is already used by mock server "${HOLDER_SERVER_NAME}".`)).toBeVisible();
      });
    } finally {
      try {
        await ms.modalCancel().click();
      } finally {
        await openMockServerFromSidebar(page, HOLDER_SERVER_NAME);
        await stopMockServer(page);
      }
    }
  });
});
