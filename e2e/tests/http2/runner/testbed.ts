import { spawn, execFileSync, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const SERVER_DIR = path.join(__dirname, '..', 'server');
const CA_PATH = path.join(SERVER_DIR, 'certs', 'ca.crt');
const FIXTURE_PATH = path.join(__dirname, '..', 'collection', 'fixtures', 'random-1mb.bin');
const READY_TIMEOUT_MS = 15000;

export interface Testbed {
  process: ChildProcess;
}

// CI generates these in the setup-testbed action; generate them here too so a local run needs no setup.
const ensureGenerated = () => {
  if (!fs.existsSync(CA_PATH)) {
    execFileSync(process.execPath, ['scripts/generate-certs.js'], { cwd: SERVER_DIR, stdio: 'inherit' });
  }
  if (!fs.existsSync(FIXTURE_PATH)) {
    execFileSync(process.execPath, ['scripts/generate-fixtures.js'], { cwd: SERVER_DIR, stdio: 'inherit' });
  }
};

// One "  <name> <description> :<port>" line per listener: dual, mtls, limited, proxyauth.
const LISTENER_COUNT = 4;
const LISTENING_LINE = /^ {2}\S.*:\d+$/gm;

// Resolves once this child has bound every listener. Waiting on its own output (not a probe)
// means a leftover server on the same ports can't pass for this one: the child fails to bind and exits.
const waitUntilListening = (child: ChildProcess) =>
  new Promise<void>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`HTTP/2 testbed did not start within ${READY_TIMEOUT_MS}ms:\n${stdout}${stderr}`));
    }, READY_TIMEOUT_MS);
    child.stderr?.on('data', (chunk) => (stderr += chunk));
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
      if ((stdout.match(LISTENING_LINE) || []).length >= LISTENER_COUNT) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`HTTP/2 testbed exited with code ${code}:\n${stderr}`));
    });
  });

export const startTestbed = async (): Promise<Testbed> => {
  ensureGenerated();
  const child = spawn(process.execPath, ['index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, QUIET: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitUntilListening(child);
  return { process: child };
};

export const stopTestbed = async (testbed?: Testbed) => {
  const child = testbed?.process;
  if (!child || child.exitCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await exited;
};
