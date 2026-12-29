const path = require('path');
const os = require('os');

const mockHandlers = {};

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel, handler) => {
      mockHandlers[channel] = handler;
    }),
    on: jest.fn()
  },
  app: { on: jest.fn(), getVersion: jest.fn(() => '0.0.0'), getPath: jest.fn(() => require('os').tmpdir()) },
  BrowserWindow: { getAllWindows: jest.fn(() => []) }
}));

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((opts = {}) => {
    const data = { ...(opts.defaults || {}) };
    return {
      get: (key, fallback) => (key in data ? data[key] : fallback),
      set: (key, value) => {
        data[key] = value;
      }
    };
  });
});

const registerNetworkIpc = require('../../src/ipc/network/index');

const collectionPathname = path.join(os.tmpdir(), 'stop-execution-collection');

const makeRequest = (uid, name, seq, script, body = { mode: 'none' }) => ({
  uid,
  name,
  seq,
  type: 'http-request',
  request: {
    method: 'GET',
    url: 'http://localhost:1/never-called',
    headers: [],
    params: [],
    body,
    auth: { mode: 'none' },
    script: { req: script }
  }
});

// Runs the given items through the real renderer:run-collection-folder handler and returns the run events
const runCollection = async (items) => {
  const mainWindow = { webContents: { send: jest.fn() } };
  registerNetworkIpc(mainWindow);

  const collection = {
    uid: 'collection-uid',
    pathname: collectionPathname,
    brunoConfig: { scripts: {} },
    root: {},
    items
  };

  await mockHandlers['renderer:run-collection-folder']({}, null, collection, { name: 'Test', variables: [] }, {}, false, 0, undefined, undefined, 'workspace-uid');

  return mainWindow.webContents.send.mock.calls
    .filter(([channel]) => channel === 'main:run-folder-event')
    .map(([, payload]) => payload);
};

const followUpRequest = makeRequest('req-2', 'Follow-up', 2, `throw new Error('Follow-up pre-request script ran');`);

describe('renderer:run-collection-folder - bru.runner.stopExecution()', () => {
  it('stops the run when the pre-request script calls stopExecution() and then throws', async () => {
    const events = await runCollection([
      makeRequest('req-1', 'Validate input', 1, `bru.runner.stopExecution();\nthrow new Error('Invalid input');`),
      followUpRequest
    ]);

    const errors = events.filter((e) => e.type === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ itemUid: 'req-1', error: 'Invalid input' });
    expect(events.some((e) => e.itemUid === 'req-2')).toBe(false);
    expect(events[events.length - 1]).toMatchObject({
      type: 'testrun-ended',
      statusText: 'collection run was terminated!'
    });
  });

  it('stops the run when the pre-request script calls stopExecution() and skipRequest()', async () => {
    const events = await runCollection([
      makeRequest('req-1', 'Validate input', 1, `bru.runner.stopExecution();\nbru.runner.skipRequest();`),
      followUpRequest
    ]);

    expect(events.some((e) => e.type === 'runner-request-skipped' && e.itemUid === 'req-1')).toBe(true);
    expect(events.some((e) => e.itemUid === 'req-2')).toBe(false);
    const ended = events.filter((e) => e.type === 'testrun-ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ statusText: 'collection run was terminated!' });
  });

  it('stops the run and keeps pre-request test results when request preparation fails after stopExecution()', async () => {
    const events = await runCollection([
      makeRequest('req-1', 'Invalid variables', 1, `test('script ran', () => {});\nbru.runner.stopExecution();`, {
        mode: 'graphql',
        graphql: { query: '{ ping }', variables: '{ invalid json' }
      }),
      followUpRequest
    ]);

    const errors = events.filter((e) => e.type === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].itemUid).toBe('req-1');
    expect(errors[0].error).toContain('Failed to parse GraphQL variables');

    const preRequestResults = events.find((e) => e.type === 'test-results-pre-request' && e.itemUid === 'req-1');
    expect(preRequestResults.preRequestTestResults).toEqual(
      expect.arrayContaining([expect.objectContaining({ description: 'script ran', status: 'pass' })])
    );

    expect(events.some((e) => e.itemUid === 'req-2')).toBe(false);
    expect(events[events.length - 1]).toMatchObject({
      type: 'testrun-ended',
      statusText: 'collection run was terminated!'
    });
  });
});
