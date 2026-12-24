// How McpClient behaves on Windows, simulated elsewhere: cross-spawn takes its Windows path and a
// shell script stands in for cmd.exe. Real Windows is covered by mcp-client.spec.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as nodeChildProcess from 'node:child_process';
import type { McpClient as McpClientClass, McpEvents, McpStdioConfig } from './mcp-client';

const STDIO_SERVER = path.join(__dirname, 'test-support/stdio-server.ts');
const simulated = process.platform === 'win32' ? describe.skip : describe;

simulated('McpClient on Windows', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;
  const comspec = process.env.comspec;
  let childProcess: jest.Mocked<typeof nodeChildProcess>;
  let directory: string;
  let McpClient: typeof McpClientClass;
  let client: McpClientClass;
  let logs: string[];

  // Stands in for cmd.exe: the arguments cmd would receive are ignored.
  const useShell = (script: string) => {
    const shell = path.join(directory, 'cmd');
    fs.writeFileSync(shell, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    process.env.comspec = shell;
  };
  const stderr = () => logs.join('');
  const connect = (config: Partial<McpStdioConfig> = {}, timeout = 5000) =>
    client.connect({
      itemUid: 'item1',
      collectionUid: 'col1',
      config: { transport: 'stdio', command: 'bruno-shim', args: [], cwd: directory, env: {}, ...config },
      timeout
    });
  const waitForStderr = async (pattern: RegExp) => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const match = stderr().match(pattern);
      if (match) return match;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`stderr never matched ${pattern}`);
  };

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mcp-win-'));
    Object.defineProperty(process, 'platform', { value: 'win32' });
    jest.resetModules();
    jest.doMock('node:child_process', () => {
      const actual = jest.requireActual('node:child_process');
      // There is no taskkill here. The stand-in only reports success and ends nothing.
      return { ...actual, execFile: jest.fn((file, args, done) => done(null)) };
    });
    childProcess = require('node:child_process');
    ({ McpClient } = require('./mcp-client'));
    logs = [];
    client = new McpClient((channel, itemUid, collectionUid, payload) => {
      if (channel === 'main:mcp:log') logs.push((payload as McpEvents['main:mcp:log']).text);
    });
  });

  afterEach(async () => {
    await client.closeAll();
    Object.defineProperty(process, 'platform', platform);
    process.env.comspec = comspec;
    if (comspec === undefined) delete process.env.comspec;
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  it('reports a missing command by name', async () => {
    useShell('exit 1');

    await expect(connect({ command: 'bruno-no-such-command' })).rejects.toMatchObject({
      message: expect.stringContaining('bruno-no-such-command')
    });
  });

  it('asks taskkill to end the process tree of a server when closing it', async () => {
    useShell(`exec "${process.execPath}" "${STDIO_SERVER}"`);
    await connect();
    const pid = Number((await waitForStderr(/pid=(\d+)\n/))[1]);

    await client.close('item1');

    expect(childProcess.execFile).toHaveBeenCalledWith('taskkill', ['/pid', String(pid), '/T', '/F'], expect.any(Function));
  });

  it('asks taskkill to end the process tree of a server whose connect fails', async () => {
    const pidFile = path.join(directory, 'pids');
    useShell(`exec "${process.execPath}" "${STDIO_SERVER}" --silent "${pidFile}"`);

    await expect(connect({}, 1000)).rejects.toMatchObject({ message: expect.any(String) });

    const started = fs.readFileSync(pidFile, 'utf8').split('\n').filter(Boolean);
    expect(childProcess.execFile).toHaveBeenCalledWith('taskkill', ['/pid', started[started.length - 1], '/T', '/F'], expect.any(Function));
  }, 15000);

  it('lets a configured variable replace an inherited one written in another case', async () => {
    useShell(`exec "${process.execPath}" "${STDIO_SERVER}" --print-env PATH`);

    await connect({ env: { Path: '/configured' } });
    const [, value] = await waitForStderr(/env=\[(.*)\]\n/);

    expect(value).toBe('/configured');
  });
});
