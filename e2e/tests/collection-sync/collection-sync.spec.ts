import fs from 'fs';
import http from 'http';
import path from 'path';
import { AddressInfo } from 'net';
import { test, expect, closeElectronApp } from '../../playwright';
import { expandCollection, expandFolderIn, openCollectionFromDialog } from '../../pages';
import { buildSidebarLocators } from '../../pages/sidebar/collection-tree';
import { waitForReadyPage } from '../../utils';
import {
  buildCollectionSyncLocators,
  checkCollectionSyncFile,
  checkCollectionSyncUrl,
  openCollectionSync,
  updateCollectionFromSync
} from '../../pages/collection-sync';

const COLLECTION_NAME = 'Synced API';

const collectionFile = (sourceUrl: string) => `opencollection: 1.0.0
info:
  name: ${COLLECTION_NAME}
extensions:
  bruno:
    collectionSync:
      sourceUrl: ${sourceUrl}
`;

// A single OpenCollection file, as the documentation Bruno generates lets readers download.
const bundle = (requests: Array<{ name: string; url: string }>, baseUrl = 'https://api.example.com') => `opencollection: 1.0.0
info:
  name: ${COLLECTION_NAME}
config:
  environments:
    - name: Example
      variables:
        - name: baseUrl
          value: ${baseUrl}
items:
  - info:
      name: Users
      type: folder
      seq: 1
    items:
${requests.map((request, index) => `      - info:
          name: ${request.name}
          type: http
          seq: ${index + 1}
        http:
          method: GET
          url: '${request.url}'
`).join('')}`;

const environmentFile = (baseUrl: string) => `name: Example
variables:
  - name: baseUrl
    value: ${baseUrl}
`;

const writeFiles = (dir: string, files: Record<string, string>) => {
  Object.entries(files).forEach(([name, content]) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  });
};

const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8');

test.describe('Collection Sync', () => {
  test('keeps a collection up to date from its collection file on a URL, and keeps the user\'s environments', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    // The publisher serves the latest version of the collection file.
    let published = '';
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/yaml' });
      res.end(published);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const sourceUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/synced-api.yml`;

    const version1 = bundle([{ name: 'List users', url: '{{baseUrl}}/users' }, { name: 'Get user', url: '{{baseUrl}}/users/1' }]);
    const version2 = bundle([
      { name: 'List users', url: '{{baseUrl}}/users?page=1' },
      { name: 'Get user', url: '{{baseUrl}}/users/1' },
      { name: 'Create user', url: '{{baseUrl}}/users' }
    ], 'https://api.example.com/v2');
    const version3 = bundle([{ name: 'List users', url: '{{baseUrl}}/users?page=1' }, { name: 'Get user', url: '{{baseUrl}}/users/1' }], 'https://api.example.com/v2');

    // The collection names the URL it syncs from.
    const collectionPath = path.join(await createTmpDir('collection-sync'), 'synced-api');
    writeFiles(collectionPath, { 'opencollection.yml': collectionFile(sourceUrl) });

    const app = await launchElectronApp({ userDataPath: await createTmpDir('collection-sync-user-data') });
    const page = await waitForReadyPage(app);
    const sync = buildCollectionSyncLocators(page);
    const { item } = buildSidebarLocators(page);

    try {
      await openCollectionFromDialog(page, app, collectionPath);

      await test.step('The dialog takes the source URL from the collection, and version 1 adds its requests', async () => {
        published = version1;
        await openCollectionSync(page, COLLECTION_NAME);
        await expect(sync.urlInput()).toHaveValue(sourceUrl);
        await checkCollectionSyncUrl(page);
        await expect(sync.added()).toContainText('Users/List users.yml');
        await expect(sync.added()).toContainText('environments/Example.yml');
        await updateCollectionFromSync(page);
        await expandCollection(page, COLLECTION_NAME);
        await expandFolderIn(page, COLLECTION_NAME, 'Users');
        await expect(item('List users')).toBeVisible();
      });

      // The user sets up their own values and adds their own environment and request.
      writeFiles(collectionPath, {
        'environments/Example.yml': environmentFile('https://my-tenant.example.com'),
        'environments/Mine.yml': environmentFile('https://mine.example.com'),
        'Users/My own request.yml': read(collectionPath, 'Users/Get user.yml').replace('Get user', 'My own request')
      });

      await test.step('Checking version 2 lists the changes, and keeps the user\'s environment', async () => {
        published = version2;
        await openCollectionSync(page, COLLECTION_NAME);
        await checkCollectionSyncUrl(page);
        await expect(sync.added()).toContainText('Users/Create user.yml');
        await expect(sync.updated()).toContainText('Users/List users.yml');
        await expect(sync.removed()).toHaveCount(0);
        await expect(sync.dialog()).toContainText('Your environments are kept as they are: Example.yml');
      });

      await test.step('Updating writes version 2 and the sidebar shows the new request', async () => {
        await updateCollectionFromSync(page);
        await expect(item('Create user')).toBeVisible();
        expect(read(collectionPath, 'Users/List users.yml')).toContain('/users?page=1');
        expect(read(collectionPath, 'environments/Example.yml')).toContain('https://my-tenant.example.com');
        expect(read(collectionPath, 'environments/Mine.yml')).toContain('https://mine.example.com');
      });

      await test.step('Version 3 removes a request the source dropped, and leaves the user\'s request', async () => {
        published = version3;
        await openCollectionSync(page, COLLECTION_NAME);
        await checkCollectionSyncUrl(page);
        await expect(sync.removed()).toContainText('Users/Create user.yml');
        await expect(sync.removed()).not.toContainText('My own request');
        await updateCollectionFromSync(page);
        await expect(item('Create user')).toHaveCount(0);
        expect(fs.existsSync(path.join(collectionPath, 'Users/Create user.yml'))).toBe(false);
        expect(fs.existsSync(path.join(collectionPath, 'Users/My own request.yml'))).toBe(true);
      });

      await test.step('Checking again finds nothing to do', async () => {
        await openCollectionSync(page, COLLECTION_NAME);
        await checkCollectionSyncUrl(page);
        await expect(sync.upToDate()).toBeVisible();
        await expect(sync.updateButton()).toBeDisabled();
      });
    } finally {
      await closeElectronApp(app);
      server.close();
    }
  });

  test('updates a collection from a collection file the user downloaded again', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    const downloads = await createTmpDir('collection-sync-downloads');
    const version1 = path.join(downloads, 'v1', 'Synced API.yml');
    const version2 = path.join(downloads, 'v2', 'Synced API.yml');
    writeFiles(path.dirname(version1), { 'Synced API.yml': bundle([{ name: 'List users', url: '{{baseUrl}}/users' }, { name: 'Get user', url: '{{baseUrl}}/users/1' }]) });
    writeFiles(path.dirname(version2), { 'Synced API.yml': bundle([{ name: 'List users', url: '{{baseUrl}}/users?page=1' }, { name: 'Create user', url: '{{baseUrl}}/users' }]) });

    const collectionPath = path.join(await createTmpDir('collection-sync-file'), 'synced-api');
    writeFiles(collectionPath, { 'opencollection.yml': `opencollection: 1.0.0\ninfo:\n  name: ${COLLECTION_NAME}\n` });

    const app = await launchElectronApp({ userDataPath: await createTmpDir('collection-sync-file-user-data') });
    const page = await waitForReadyPage(app);
    const sync = buildCollectionSyncLocators(page);
    const { item } = buildSidebarLocators(page);

    const syncFrom = async (file: string) => {
      await openCollectionSync(page, COLLECTION_NAME);
      await checkCollectionSyncFile(page, file);
      await expect(sync.changes()).toBeVisible();
    };

    try {
      await openCollectionFromDialog(page, app, collectionPath);

      await test.step('Picking version 1 adds its requests and environment', async () => {
        await syncFrom(version1);
        await expect(sync.added()).toContainText('Users/List users.yml');
        await expect(sync.added()).toContainText('environments/Example.yml');
        await updateCollectionFromSync(page);
        await expandCollection(page, COLLECTION_NAME);
        await expandFolderIn(page, COLLECTION_NAME, 'Users');
        await expect(item('Get user')).toBeVisible();
      });

      // The user sets up their own values.
      writeFiles(collectionPath, { 'environments/Example.yml': environmentFile('https://my-tenant.example.com') });

      await test.step('Picking version 2 updates, adds and removes requests, and keeps the user\'s environment', async () => {
        await syncFrom(version2);
        await expect(sync.added()).toContainText('Users/Create user.yml');
        await expect(sync.updated()).toContainText('Users/List users.yml');
        await expect(sync.removed()).toContainText('Users/Get user.yml');
        await updateCollectionFromSync(page);
        await expect(item('Create user')).toBeVisible();
        await expect(item('Get user')).toHaveCount(0);
        expect(read(collectionPath, 'Users/List users.yml')).toContain('/users?page=1');
        expect(read(collectionPath, 'environments/Example.yml')).toContain('https://my-tenant.example.com');
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
