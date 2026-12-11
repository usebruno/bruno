// A minimal stdio MCP server run by the McpClient tests. Flags:
//   --exit-on-call      exit with code 3 when a tool is called
//   --noise             write a non-JSON line to stdout before anything else
//   --print-env NAME    write that environment variable to stderr
//   --echo-args         write the arguments after the flags to stderr
//   --split-stderr      write a two-byte character to stderr one byte at a time
//   --silent FILE       add the process id to FILE and never answer
//   --ignore-sigterm    stay alive when asked to stop
//   --exit-after-initialize  exit as soon as the handshake is answered
//   --exit-on-listen    answer as a modern server, then exit when listened to
// Run by plain node, which strips the types: values are required, and only types are imported.
import type * as nodeFs from 'node:fs';
import type * as nodeReadline from 'node:readline';
import type { ReceivedMessage } from './legacy-server';

const fs: typeof nodeFs = require('node:fs');
const readline: typeof nodeReadline = require('node:readline');
const { handleMessage } = require('./legacy-server.ts') as typeof import('./legacy-server');

const flags = process.argv.slice(2);
const envFlag = flags.indexOf('--print-env');

if (flags.includes('--noise')) process.stdout.write('starting server...\n');
if (envFlag !== -1) process.stderr.write(`env=[${process.env[flags[envFlag + 1]] || ''}]\n`);
if (flags.includes('--echo-args')) process.stderr.write(`args=${JSON.stringify(flags)}\n`);
process.stderr.write(`pid=${process.pid}\n`);

if (flags.includes('--split-stderr')) {
  const bytes = Buffer.from('\u00e9\n');
  process.stderr.write(bytes.subarray(0, 1));
  setTimeout(() => process.stderr.write(bytes.subarray(1)), 50);
}

const silentFlag = flags.indexOf('--silent');
if (silentFlag !== -1) {
  fs.appendFileSync(flags[silentFlag + 1], `${process.pid}\n`);
  setInterval(() => {}, 1000);
}
if (flags.includes('--ignore-sigterm')) process.on('SIGTERM', () => {});

const send = (reply: object) => process.stdout.write(`${JSON.stringify(reply)}\n`);

const discovered = {
  resultType: 'complete',
  supportedVersions: ['2026-07-28'],
  capabilities: { tools: { listChanged: true } },
  ttlMs: 0,
  cacheScope: 'private',
  _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'exiting', version: '1.0.0' } }
};

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message: ReceivedMessage = JSON.parse(line);
  if (flags.includes('--exit-on-call') && message.method === 'tools/call') {
    process.exit(3);
  }
  if (flags.includes('--exit-on-listen')) {
    if (message.method === 'server/discover') send({ jsonrpc: '2.0', id: message.id, result: discovered });
    if (message.method === 'subscriptions/listen') process.exit(1);
    return;
  }
  const reply = silentFlag === -1 && handleMessage(message);
  if (!reply) return;
  if (flags.includes('--exit-after-initialize') && message.method === 'initialize') {
    // Closed and exited at once, so that the client's next message finds the server gone.
    fs.closeSync(0);
    fs.writeSync(1, `${JSON.stringify(reply)}\n`);
    process.exit(0);
  }
  send(reply);
});
