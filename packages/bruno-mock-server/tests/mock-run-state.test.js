const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { EventEmitter } = require('events');
const { claimRunState, listRunStates } = require('../src/mock-run-state');

const refusedRequest = () => {
  const request = new EventEmitter();
  request.end = () => {};
  request.destroy = () => {};
  setImmediate(() => request.emit('error', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })));
  return request;
};

describe('stale run record cleanup', () => {
  let homeDir;
  let savedSnapRealHome;

  const recordsDir = () => path.join(homeDir, '.bruno', 'mock-servers');
  const recordPath = () => path.join(recordsDir(), fs.readdirSync(recordsDir())[0]);
  const readRecord = () => JSON.parse(fs.readFileSync(recordPath(), 'utf8'));

  const record = (fields = {}) => ({
    mockFile: path.join(homeDir, 'mocks', 'orders.yml'),
    workspacePath: homeDir,
    name: 'orders',
    pid: process.pid,
    port: 1,
    host: '127.0.0.1',
    startedBy: 'cli',
    runId: 'first-run',
    ...fields
  });

  beforeEach(async () => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-run-state-'));
    savedSnapRealHome = process.env.SNAP_REAL_HOME;
    delete process.env.SNAP_REAL_HOME;
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    expect(await claimRunState(record())).toBeNull();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (savedSnapRealHome !== undefined) {
      process.env.SNAP_REAL_HOME = savedSnapRealHome;
    }
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  it('removes a stale record that is unchanged', async () => {
    jest.spyOn(http, 'request').mockImplementation(refusedRequest);

    expect(await listRunStates()).toEqual([]);
    expect(fs.readdirSync(recordsDir())).toEqual([]);
  });

  it.each([
    ['pid', (record) => ({ ...record, pid: record.pid + 1 })],
    ['startedAt', (record) => ({ ...record, startedAt: new Date(Date.parse(record.startedAt) + 1000).toISOString() })]
  ])('keeps a record replaced with a different %s while its stale copy was probed', async (_field, replace) => {
    let replacement = null;
    jest.spyOn(http, 'request').mockImplementation(() => {
      replacement = replace(readRecord());
      fs.writeFileSync(recordPath(), JSON.stringify(replacement));
      return refusedRequest();
    });

    await listRunStates();

    expect(readRecord()).toEqual(replacement);
  });

  it('refuses a claim while another live process holds the record, and leaves that record in place', async () => {
    const listener = http.createServer((req, res) => res.writeHead(204, { 'x-bruno-mock-run-id': 'first-run' }).end());
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const { port } = listener.address();
    fs.writeFileSync(recordPath(), JSON.stringify({ ...readRecord(), pid: process.ppid, port }));

    try {
      const holder = await claimRunState(record({ port: 2, runId: 'second-run' }));
      expect(holder).toEqual(expect.objectContaining({ pid: process.ppid, port }));
      expect(readRecord()).toEqual(expect.objectContaining({ pid: process.ppid, port }));
      expect(fs.readdirSync(recordsDir())).toHaveLength(1);
    } finally {
      await new Promise((resolve) => listener.close(resolve));
    }
  });

  it('takes over a stale record', async () => {
    jest.spyOn(http, 'request').mockImplementation(refusedRequest);

    expect(await claimRunState(record({ port: 2 }))).toBeNull();
    expect(readRecord()).toEqual(expect.objectContaining({ port: 2 }));
  });
});
