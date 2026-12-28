const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');

const mockStoreFiles = {};
const mockHandlers = {};
let mockUserDataDir;

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel, handler) => {
      mockHandlers[channel] = handler;
    }),
    on: jest.fn(),
    emit: jest.fn()
  },
  app: { getPath: () => mockUserDataDir, getVersion: () => '0.0.0', isPackaged: false },
  dialog: {},
  shell: {},
  BrowserWindow: jest.fn()
}));

jest.mock('electron-store', () => {
  const { get, has, set } = jest.requireActual('lodash');
  const clone = (value) => JSON.parse(JSON.stringify(value));
  return jest.fn().mockImplementation(({ name } = {}) => {
    mockStoreFiles[name] = mockStoreFiles[name] || {};
    const file = () => mockStoreFiles[name];
    return {
      get: (key, defaultValue) => (has(file(), key) ? clone(get(file(), key)) : defaultValue),
      set: (key, value) => set(file(), key, clone(value)),
      delete: () => {}
    };
  });
});

jest.mock('../../src/utils/oauth2-protocol-handler', () => ({}));
jest.mock('../../src/app/collection-watcher', () => ({}));
jest.mock('../../src/ipc/network/cert-utils', () => ({}));
jest.mock('../../src/utils/constants', () => ({ REQUEST_TYPES: [] }));

const registerCollectionsIpc = require('../../src/ipc/collection');
const { getOpenApiSyncSourceState } = require('../../src/ipc/openapi-sync-sources');

const SPEC = { openapi: '3.0.0', info: { title: 'spec', version: '1' }, paths: {} };

describe('OpenAPI sync source approval on import', () => {
  let workDir;

  beforeEach(() => {
    Object.keys(mockStoreFiles).forEach((name) => {
      mockStoreFiles[name] = {};
    });
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-import-approval-'));
    mockUserDataDir = path.join(workDir, 'userData');
    registerCollectionsIpc({ webContents: { send: jest.fn() } }, {});
  });

  afterEach(() => fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3 }));

  it('approves the source of a collection imported from an OpenAPI spec', async () => {
    const sourceUrl = 'https://example.com/openapi.json';
    const collection = {
      uid: 'c1',
      name: 'imported',
      items: [],
      environments: [],
      root: {},
      brunoConfig: { version: '1', name: 'imported', type: 'collection', openapi: [{ sourceUrl }] }
    };

    await mockHandlers['renderer:import-collection'](null, collection, workDir, { format: 'bru', rawOpenAPISpecs: { c1: SPEC } });

    expect(getOpenApiSyncSourceState({ collectionPath: path.join(workDir, 'imported') })).toMatchObject({ status: 'approved' });
  });
});
