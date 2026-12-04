// A minimal stdio MCP server run by the McpClient tests. Flags:
//   --exit-on-call      exit with code 3 when a tool is called
//   --noise             write a non-JSON line to stdout before anything else
//   --print-env NAME    write that environment variable to stderr
//   --echo-args         write the arguments after the flags to stderr
//   --split-stderr      write a two-byte character to stderr one byte at a time
//   --silent FILE       add the process id to FILE and never answer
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
if (silentFlag !== -1) fs.appendFileSync(flags[silentFlag + 1], `${process.pid}\n`);
if (silentFlag !== -1) setInterval(() => {}, 1000);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message: ReceivedMessage = JSON.parse(line);
  if (flags.includes('--exit-on-call') && message.method === 'tools/call') {
    process.exit(3);
  }
  const reply = silentFlag === -1 && handleMessage(message);
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
});
