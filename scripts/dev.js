const { spawn, spawnSync } = require('child_process');
const path = require('path');
const readline = require('readline');
const { stripVTControlCharacters } = require('util');

// ANSI color codes
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  red: '\x1b[31m'
};

const log = {
  info: (msg) => console.log(`${colors.cyan}ℹ${colors.reset} ${msg}`),
  success: (msg) => console.log(`${colors.green}✓${colors.reset} ${msg}`),
  warn: (msg) => console.log(`${colors.yellow}⚠${colors.reset} ${msg}`),
  error: (msg) => console.log(`${colors.red}✗${colors.reset} ${msg}`),
  label: (label, msg) => console.log(`${colors.bright}${colors.magenta}[${label}]${colors.reset} ${msg}`)
};

const rootDir = path.join(__dirname, '..');
const webDir = path.join(rootDir, 'packages/bruno-app');
const electronDir = path.join(rootDir, 'packages/bruno-electron');

let electronProcess = null;
let detectedPort = null;

// Regex to match rsbuild's local URL output (e.g., "➜ Local:    http://localhost:3000/")
const portRegex = /Local:\s+http:\/\/localhost:(\d+)/;

console.log(`\n${colors.bright}${colors.yellow}🚀 Starting Bruno development environment...${colors.reset}\n`);

// Start the rsbuild dev server
const webProcess = spawn('npm', ['run', 'dev'], {
  cwd: webDir,
  stdio: ['inherit', 'pipe', 'pipe'],
  shell: true
});

// Returns the port from rsbuild's local URL line, or null for any other line.
// On Windows rsbuild colors its output even when piped, so the ANSI codes
// must be stripped before matching.
function parseDevServerPort(line) {
  const match = stripVTControlCharacters(line).match(portRegex);
  return match ? match[1] : null;
}

function handleDevServerLine(line) {
  if (detectedPort) {
    return;
  }

  const port = parseDevServerPort(line);
  if (!port) {
    return;
  }

  detectedPort = port;
  log.success(`Detected dev server on port ${colors.bright}${detectedPort}${colors.reset}`);
  startElectron(detectedPort);
}

// Echo the dev server output as-is and scan it for the port line by line.
// Matching whole lines instead of raw chunks keeps a URL that is split across
// chunks from being missed or cut short.
function watchDevServerOutput(stream, target) {
  stream.on('data', (data) => target.write(data));
  readline.createInterface({ input: stream }).on('line', handleDevServerLine);
}

watchDevServerOutput(webProcess.stdout, process.stdout);
watchDevServerOutput(webProcess.stderr, process.stderr);

webProcess.on('close', (code) => {
  log.info(`Web process exited with code ${code}`);
  cleanup();
});

function startElectron(port) {
  log.info(`Starting Electron with ${colors.cyan}BRUNO_DEV_PORT=${port}${colors.reset}`);

  electronProcess = spawn('npm', ['run', 'dev'], {
    cwd: electronDir,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      BRUNO_DEV_PORT: port
    }
  });

  electronProcess.on('close', (code) => {
    log.info(`Electron process exited with code ${code}`);
    cleanup();
  });
}

// With shell: true, kill() only terminates the cmd.exe wrapper on Windows and
// leaves the real process running, so the whole process tree is killed there.
function killProcess(child) {
  if (!child || !child.pid || child.killed || child.exitCode !== null) {
    return;
  }

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill();
  }
}

function cleanup() {
  killProcess(webProcess);
  killProcess(electronProcess);
  process.exit(0);
}

// Handle termination signals (SIGHUP covers Windows, where SIGINT/SIGTERM are
// unreliable for processes spawned with shell: true)
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('SIGHUP', cleanup);
