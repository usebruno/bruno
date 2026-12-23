const net = require('net');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { EventEmitter } = require('events');
const {
  checkPortAvailable,
  suggestPort,
  start,
  stop
} = require('../src/mock-server');

// Hangs up on purpose: a socket that is never read never notices the probe go, stalling close().
const listen = (host) => new Promise((resolve, reject) => {
  const server = net.createServer((socket) => socket.destroy());
  server.once('error', reject);
  server.listen(0, host, () => resolve(server));
});

describe('mock-server port availability', () => {
  let server;
  let workspacePath;
  let homeDir;
  let savedSnapRealHome;

  beforeEach(() => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-port-home-'));
    savedSnapRealHome = process.env.SNAP_REAL_HOME;
    delete process.env.SNAP_REAL_HOME;
    jest.spyOn(os, 'homedir').mockReturnValue(homeDir);
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    try {
      await stop('mock-self-port');
    } catch {
      // not running
    }
    if (workspacePath) {
      fs.rmSync(workspacePath, { recursive: true, force: true });
      workspacePath = null;
    }
    jest.restoreAllMocks();
    if (savedSnapRealHome !== undefined) {
      process.env.SNAP_REAL_HOME = savedSnapRealHome;
    }
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  it('treats a wildcard listener as unavailable', async () => {
    server = await listen('0.0.0.0');
    const port = server.address().port;

    const result = await checkPortAvailable(port);

    expect(result).toEqual({
      available: false,
      reason: 'system',
      message: `Port ${port} is already in use by another program.`
    });
  });

  it('treats a port whose probe times out as available, so the real listen error is reported', async () => {
    jest.spyOn(net, 'connect').mockImplementation(() => {
      const socket = new EventEmitter();
      socket.destroy = () => {};
      socket.setTimeout = () => setImmediate(() => socket.emit('timeout'));
      return socket;
    });

    expect(await checkPortAvailable(4321, { host: '10.255.255.1' })).toEqual({ available: true, reason: null });
  });

  it.each([0, 70000, 4000.5, 'abc'])('rejects port %p as invalid', async (port) => {
    expect(await checkPortAvailable(port)).toEqual({
      available: false,
      reason: 'invalid',
      message: 'Port must be between 1 and 65535.'
    });
  });

  it('reports a port another mock file is set to use', async () => {
    expect(await checkPortAvailable(4321, { additionalUsedPorts: [4321] })).toEqual({
      available: false,
      reason: 'bruno-config',
      message: 'Port 4321 is already used by another mock server.'
    });
  });

  it('suggestPort skips an occupied wildcard port', async () => {
    server = await listen('0.0.0.0');
    const port = server.address().port;

    const suggested = await suggestPort(port);

    expect(suggested).toBe(port + 1);
  });

  it('treats a free port as available', async () => {
    server = await listen('127.0.0.1');
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    server = null;

    const result = await checkPortAvailable(port);

    expect(result).toEqual({ available: true, reason: null });
  });

  it('does not treat a running mock as a system conflict for itself', async () => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-port-'));
    server = await listen('127.0.0.1');
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    server = null;

    await start({
      mockServerUid: 'mock-self-port',
      serverName: 'Self Port',
      sourceType: 'manual',
      workspacePath,
      port
    });

    const forSelf = await checkPortAvailable(port, { mockServerUid: 'mock-self-port' });
    const forOther = await checkPortAvailable(port, { mockServerUid: 'other-mock' });

    expect(forSelf).toEqual({ available: true, reason: null });
    expect(forOther).toEqual({
      available: false,
      reason: 'bruno',
      message: `Port ${port} is already used by mock server "Self Port".`
    });
  });
});
