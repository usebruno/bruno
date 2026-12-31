const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');

const mockStoreFiles = {};
let mockUserDataDir;

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: { getPath: () => mockUserDataDir, getVersion: () => '0.0.0', isPackaged: false }
}));

jest.mock('electron-store', () => {
  const { get, has, set } = jest.requireActual('lodash');
  const clone = (value) => JSON.parse(JSON.stringify(value));
  return jest.fn().mockImplementation(({ name }) => {
    mockStoreFiles[name] = mockStoreFiles[name] || {};
    const file = () => mockStoreFiles[name];
    return {
      get: (key, defaultValue) => (has(file(), key) ? clone(get(file(), key)) : defaultValue),
      set: (key, value) => set(file(), key, clone(value))
    };
  });
});

const { ipcMain } = require('electron');
const registerOpenAPISyncIpc = require('../../src/ipc/openapi-sync');

const { _test: { fetchSpecFromSource } } = registerOpenAPISyncIpc;
const { cleanupSpecFilesForCollection, saveSpecAndUpdateMetadata } = registerOpenAPISyncIpc;
const {
  getOpenApiSyncSourceState,
  approveOpenApiSyncSource,
  dismissOpenApiSyncSource
} = require('../../src/ipc/openapi-sync-sources');
const { isLocalOrPrivateHost, describeSource, forgetMissingCollections } = require('../../src/services/openapi-sync-sources');

const SPEC = JSON.stringify({ openapi: '3.0.0', info: { title: 'spec', version: '1' }, paths: {} });

const writeCollection = (collectionPath, openapi) => {
  fs.mkdirSync(collectionPath, { recursive: true });
  fs.writeFileSync(
    path.join(collectionPath, 'bruno.json'),
    JSON.stringify({ version: '1', name: 'shared', type: 'collection', ...(openapi ? { openapi: [openapi] } : {}) })
  );
};

const readSpecMetadata = () => {
  const metadataPath = path.join(mockUserDataDir, 'specs', 'metadata.json');
  return fs.existsSync(metadataPath) ? JSON.parse(fs.readFileSync(metadataPath, 'utf8')) : {};
};

const writeSyncedSpecMetadata = (collectionPath, sourceUrl) => {
  const specsDir = path.join(mockUserDataDir, 'specs');
  fs.mkdirSync(specsDir, { recursive: true });
  fs.writeFileSync(path.join(specsDir, 'metadata.json'), JSON.stringify({ [collectionPath]: [{ filename: 'spec.json', sourceUrl }] }));
};

describe('OpenAPI sync source approval', () => {
  let server;
  let requests;
  let sourceUrl;
  let workDir;
  let collectionPath;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      requests.push(req.url);
      res.setHeader('content-type', 'application/json');
      res.end(SPEC);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    sourceUrl = `http://127.0.0.1:${server.address().port}/openapi.json`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    requests = [];
    Object.keys(mockStoreFiles).forEach((name) => {
      mockStoreFiles[name] = {};
    });
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-source-approval-'));
    mockUserDataDir = path.join(workDir, 'userData');
    collectionPath = path.join(workDir, 'shared collection');
  });

  afterEach(() => fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3 }));

  const fetchFromSource = (url = sourceUrl) => fetchSpecFromSource({ collectionUid: 'c1', collectionPath, sourceUrl: url });

  it('does not send any request for a source that came with the collection', async () => {
    writeCollection(collectionPath, { sourceUrl, autoCheck: true, autoCheckInterval: 5 });

    const result = await fetchFromSource();

    expect(result.errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'pending', autoCheck: false, kind: 'url', isLocalOrPrivate: true });
  });

  it('ignores auto check settings written in the collection file', () => {
    writeCollection(collectionPath, { sourceUrl, autoCheck: true, autoCheckInterval: 15 });

    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'pending', autoCheck: false, autoCheckInterval: 5 });
  });

  it('fetches once the user approves the source', async () => {
    writeCollection(collectionPath, { sourceUrl });

    approveOpenApiSyncSource({ collectionPath, autoCheck: true, autoCheckInterval: 30 });
    const result = await fetchFromSource();

    expect(result.error).toBeUndefined();
    expect(requests).toHaveLength(1);
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', autoCheck: true, autoCheckInterval: 30 });
  });

  it('stops fetching when the collection file changes the source after approval', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });

    const changedUrl = sourceUrl.replace('openapi.json', 'other.json');
    writeCollection(collectionPath, { sourceUrl: changedUrl });

    expect((await fetchFromSource(changedUrl)).errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('pending');
  });

  it('refuses a request for an approved collection when the renderer asks for a different url', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });

    const result = await fetchFromSource(sourceUrl.replace('openapi.json', 'elsewhere.json'));

    expect(result.errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
  });

  it('keeps syncing a source this user already synced before the upgrade, with its old auto check settings', async () => {
    writeCollection(collectionPath, { sourceUrl, autoCheck: false, autoCheckInterval: 60 });
    writeSyncedSpecMetadata(collectionPath, sourceUrl);

    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', autoCheck: false, autoCheckInterval: 60 });
    expect((await fetchFromSource()).error).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it('moves a legacy auto check interval the UI does not offer to the default when migrating', () => {
    writeCollection(collectionPath, { sourceUrl, autoCheck: true, autoCheckInterval: 10 });
    writeSyncedSpecMetadata(collectionPath, sourceUrl);

    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', autoCheck: true, autoCheckInterval: 5 });
  });

  it('does not migrate when the synced source differs from the one in the collection file', () => {
    writeCollection(collectionPath, { sourceUrl: sourceUrl.replace('openapi.json', 'swapped.json') });
    writeSyncedSpecMetadata(collectionPath, sourceUrl);

    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('pending');
  });

  it('remembers a dismissed source without approving it', async () => {
    writeCollection(collectionPath, { sourceUrl });

    expect(dismissOpenApiSyncSource({ collectionPath })).toMatchObject({ status: 'dismissed', autoCheck: false });
    expect((await fetchFromSource()).errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
  });

  it('stops fetching when an approved source is dismissed', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });

    expect(dismissOpenApiSyncSource({ collectionPath })).toMatchObject({ status: 'dismissed', autoCheck: false });
    expect((await fetchFromSource()).errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
  });

  it('approves nothing when the collection file changed after the banner showed its source', async () => {
    writeCollection(collectionPath, { sourceUrl });
    const shown = getOpenApiSyncSourceState({ collectionPath }).source;
    const swapped = sourceUrl.replace('openapi.json', 'swapped.json');
    writeCollection(collectionPath, { sourceUrl: swapped });

    expect(() => approveOpenApiSyncSource({ collectionPath, expectedSource: shown })).toThrow(/changed since it was shown/);
    expect(() => dismissOpenApiSyncSource({ collectionPath, expectedSource: shown })).toThrow(/changed since it was shown/);
    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('pending');
    expect((await fetchFromSource(swapped)).errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(requests).toEqual([]);
  });

  it('refuses a settings save that would keep the shown source after the collection file switched to another', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    const shown = getOpenApiSyncSourceState({ collectionPath }).source;
    const swapped = sourceUrl.replace('openapi.json', 'swapped.json');
    writeCollection(collectionPath, { sourceUrl: swapped });

    expect(() => approveOpenApiSyncSource({ collectionPath, sourceUrl, expectedSource: shown })).toThrow(/changed since it was shown/);
    expect((await fetchFromSource(swapped)).errorCode).toBe('SOURCE_NOT_APPROVED');
  });

  it('approves a new source typed in settings while the collection file still has the shown one', () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    const shown = getOpenApiSyncSourceState({ collectionPath }).source;
    const typed = sourceUrl.replace('openapi.json', 'typed.json');

    approveOpenApiSyncSource({ collectionPath, sourceUrl: typed, expectedSource: shown });

    writeCollection(collectionPath, { sourceUrl: typed });
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', source: typed });
  });

  it('approves the source the banner showed when it has not changed, with the interval limited to the offered options', () => {
    writeCollection(collectionPath, { sourceUrl });
    const shown = getOpenApiSyncSourceState({ collectionPath }).source;

    expect(approveOpenApiSyncSource({ collectionPath, expectedSource: shown, autoCheck: true, autoCheckInterval: 7 }))
      .toMatchObject({ status: 'approved', autoCheck: true, autoCheckInterval: 5 });
  });

  it('treats a relative file source and its absolute form as the same approved source', async () => {
    fs.mkdirSync(collectionPath, { recursive: true });
    fs.writeFileSync(path.join(workDir, 'spec.json'), SPEC);
    writeCollection(collectionPath, { sourceUrl: '../spec.json' });

    approveOpenApiSyncSource({ collectionPath });

    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', source: path.join(workDir, 'spec.json') });
    expect((await fetchFromSource('../spec.json')).content).toBe(SPEC);
    expect((await fetchFromSource(path.join(workDir, 'spec.json'))).content).toBe(SPEC);
  });

  it('reads the approved file, not a look-alike with a trailing space', async () => {
    const specPath = path.join(workDir, 'spec.json');
    fs.writeFileSync(specPath, SPEC);
    fs.writeFileSync(`${specPath} `, 'not approved');
    writeCollection(collectionPath, { sourceUrl: specPath });
    approveOpenApiSyncSource({ collectionPath });

    expect((await fetchFromSource(`${specPath} `)).content).toBe(SPEC);
  });

  it('gates a local file source the same way', async () => {
    const specPath = path.join(workDir, 'spec.json');
    fs.writeFileSync(specPath, SPEC);
    writeCollection(collectionPath, { sourceUrl: specPath });

    expect((await fetchFromSource(specPath)).errorCode).toBe('SOURCE_NOT_APPROVED');
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'pending', kind: 'file' });

    approveOpenApiSyncSource({ collectionPath });
    expect((await fetchFromSource(specPath)).content).toBe(SPEC);
  });

  it('asks again when only the letter case of a file source changes', () => {
    writeCollection(collectionPath, { sourceUrl: path.join(workDir, 'spec.json') });
    approveOpenApiSyncSource({ collectionPath });

    writeCollection(collectionPath, { sourceUrl: path.join(workDir, 'SPEC.json') });
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'pending' });
  });

  it('keeps an approval and a dismissal after the app restarts', () => {
    const otherCollectionPath = path.join(workDir, 'other collection');
    writeCollection(collectionPath, { sourceUrl });
    writeCollection(otherCollectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    dismissOpenApiSyncSource({ collectionPath: otherCollectionPath });

    jest.isolateModules(() => {
      const { getOpenApiSyncSourceState: readAfterRestart } = require('../../src/ipc/openapi-sync-sources');
      expect(readAfterRestart({ collectionPath }).status).toBe('approved');
      expect(readAfterRestart({ collectionPath: otherCollectionPath }).status).toBe('dismissed');
    });
  });

  it('forgets the approval when sync is disconnected, so connecting the same source asks again', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    registerOpenAPISyncIpc({ webContents: { send: jest.fn() } });
    const [, disconnect] = ipcMain.handle.mock.calls.find(([channel]) => channel === 'renderer:remove-openapi-sync-config');

    await disconnect({}, { collectionPath });
    writeCollection(collectionPath, { sourceUrl });

    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('pending');
    expect((await fetchFromSource()).errorCode).toBe('SOURCE_NOT_APPROVED');
  });

  it('forgets the approval when the collection is removed, so adding it back asks again', () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });

    cleanupSpecFilesForCollection(collectionPath);

    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('pending');
  });

  it('drops the entries of collections whose folder is gone and keeps the rest', async () => {
    const goneCollectionPath = path.join(workDir, 'gone collection');
    writeCollection(collectionPath, { sourceUrl });
    writeCollection(goneCollectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    approveOpenApiSyncSource({ collectionPath: goneCollectionPath });
    fs.rmSync(goneCollectionPath, { recursive: true });

    await forgetMissingCollections();

    expect(Object.keys(readSpecMetadata())).toEqual([collectionPath]);
    expect(getOpenApiSyncSourceState({ collectionPath }).status).toBe('approved');
  });

  it('keeps the approval on the collection\'s spec entry in metadata.json, before any spec is saved', () => {
    writeCollection(collectionPath, { sourceUrl });

    approveOpenApiSyncSource({ collectionPath, autoCheck: true, autoCheckInterval: 15 });

    expect(readSpecMetadata()).toEqual({ [collectionPath]: [{ approvedSource: sourceUrl, autoCheck: true, autoCheckInterval: 15 }] });
    expect(fs.existsSync(path.join(mockUserDataDir, 'openapi-sync-sources.json'))).toBe(false);
  });

  it('keeps the approval when a synced spec is saved to the same entry', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath, autoCheck: true, autoCheckInterval: 30 });

    await saveSpecAndUpdateMetadata({ collectionPath, specContent: SPEC });

    const [entry] = readSpecMetadata()[collectionPath];
    expect(entry).toEqual({ filename: expect.stringMatching(/\.json$/), sourceUrl, approvedSource: sourceUrl, autoCheck: true, autoCheckInterval: 30 });
    expect(fs.existsSync(path.join(mockUserDataDir, 'specs', entry.filename))).toBe(true);
    expect(getOpenApiSyncSourceState({ collectionPath })).toMatchObject({ status: 'approved', autoCheck: true, autoCheckInterval: 30 });
  });

  it('removes an approval-only entry with the collection and keeps no spec file reference', () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });

    expect(() => cleanupSpecFilesForCollection(collectionPath)).not.toThrow();

    expect(readSpecMetadata()).toEqual({});
  });

  it('removes the saved spec file and the approval together when the collection is removed', async () => {
    writeCollection(collectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath });
    await saveSpecAndUpdateMetadata({ collectionPath, specContent: SPEC });
    const [{ filename }] = readSpecMetadata()[collectionPath];

    cleanupSpecFilesForCollection(collectionPath);

    expect(readSpecMetadata()).toEqual({});
    expect(fs.existsSync(path.join(mockUserDataDir, 'specs', filename))).toBe(false);
  });

  it('keeps the saved spec of a gone collection folder and drops only its approval', async () => {
    const goneCollectionPath = path.join(workDir, 'gone collection');
    writeCollection(goneCollectionPath, { sourceUrl });
    approveOpenApiSyncSource({ collectionPath: goneCollectionPath });
    await saveSpecAndUpdateMetadata({ collectionPath: goneCollectionPath, specContent: SPEC });
    fs.rmSync(goneCollectionPath, { recursive: true });

    await forgetMissingCollections();

    expect(readSpecMetadata()[goneCollectionPath]).toEqual([{ filename: expect.any(String), sourceUrl }]);
  });

  it('reports no source for a collection without sync', () => {
    writeCollection(collectionPath, null);

    expect(getOpenApiSyncSourceState({ collectionPath })).toEqual({ status: 'none' });
    expect(() => approveOpenApiSyncSource({ collectionPath })).toThrow(/no sync source/);
  });

  it('rejects a relative collection path', () => {
    expect(() => getOpenApiSyncSourceState({ collectionPath: 'relative/path' })).toThrow(/collection path is required/);
  });
});

describe('isLocalOrPrivateHost', () => {
  it.each([
    'localhost', 'api.localhost', '127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.10', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '[::1]', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', 'intranet', 'printer.local'
  ])('flags %s', (host) => {
    expect(isLocalOrPrivateHost(host)).toBe(true);
  });

  it.each(['example.com', 'api.github.com', '8.8.8.8', '172.32.0.1', '2606:4700::1111'])('does not flag %s', (host) => {
    expect(isLocalOrPrivateHost(host)).toBe(false);
  });

  it('flags hostnames the way URL parsing hands them over', () => {
    expect(isLocalOrPrivateHost(new URL('http://[::ffff:127.0.0.1]/').hostname)).toBe(true);
    expect(isLocalOrPrivateHost(new URL('http://localhost./').hostname)).toBe(true);
    expect(isLocalOrPrivateHost(new URL('http://LOCALHOST/').hostname)).toBe(true);
  });
});

describe('describeSource', () => {
  it('labels a Windows network share as a network share, not a local file', () => {
    expect(describeSource('\\\\attacker\\share\\spec.json')).toEqual({ kind: 'network-share', isLocalOrPrivate: true });
    expect(describeSource('//attacker/share/spec.json')).toEqual({ kind: 'network-share', isLocalOrPrivate: true });
    expect(describeSource('/home/me/spec.json')).toEqual({ kind: 'file', isLocalOrPrivate: true });
  });
});
