const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { EventEmitter } = require('events');
const { listRunStates, writeRunState } = require('../src/mock-run-state');

const refusedSocket = () => {
  const socket = new EventEmitter();
  socket.setTimeout = () => socket;
  socket.destroy = () => {};
  setImmediate(() => socket.emit('error', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })));
  return socket;
};

describe('stale run record cleanup', () => {
  let homeDir;
  let savedSnapRealHome;

  const recordsDir = () => path.join(homeDir, '.bruno', 'mock-servers');
  const recordPath = () => path.join(recordsDir(), fs.readdirSync(recordsDir())[0]);
  const readRecord = () => JSON.parse(fs.readFileSync(recordPath(), 'utf8'));

  beforeEach(() => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-run-state-'));
    savedSnapRealHome = process.env.SNAP_REAL_HOME;
    delete process.env.SNAP_REAL_HOME;
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
    writeRunState({ mockFile: path.join(homeDir, 'mocks', 'orders.yml'), workspacePath: homeDir, name: 'orders', pid: process.pid, port: 1, host: '127.0.0.1', startedBy: 'cli' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (savedSnapRealHome !== undefined) {
      process.env.SNAP_REAL_HOME = savedSnapRealHome;
    }
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  it('removes a stale record that is unchanged', async () => {
    jest.spyOn(net, 'connect').mockImplementation(refusedSocket);

    expect(await listRunStates()).toEqual([]);
    expect(fs.readdirSync(recordsDir())).toEqual([]);
  });

  it.each([
    ['pid', (record) => ({ ...record, pid: record.pid + 1 })],
    ['startedAt', (record) => ({ ...record, startedAt: new Date(Date.parse(record.startedAt) + 1000).toISOString() })]
  ])('keeps a record replaced with a different %s while its stale copy was probed', async (_field, replace) => {
    let replacement = null;
    jest.spyOn(net, 'connect').mockImplementation(() => {
      replacement = replace(readRecord());
      fs.writeFileSync(recordPath(), JSON.stringify(replacement));
      return refusedSocket();
    });

    await listRunStates();

    expect(readRecord()).toEqual(replacement);
  });
});
