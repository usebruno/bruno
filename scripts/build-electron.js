const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT_DIR, stageElectronWeb } = require('./stage-electron-web');

const VALID_TARGETS = new Set(['mac', 'win', 'linux', 'deb', 'rpm', 'snap']);

function resolveTarget(targetArg, platform = os.platform()) {
  if (targetArg) {
    if (!VALID_TARGETS.has(targetArg)) {
      throw new Error(`Invalid build distribution target "${targetArg}". Expected one of: ${[...VALID_TARGETS].join(', ')}`);
    }
    return targetArg;
  }

  if (platform === 'win32') {
    return 'win';
  }
  if (platform === 'darwin') {
    return 'mac';
  }
  return 'linux';
}

function execCommandWithOutput(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const childProcess = spawn(command, args, {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      ...options
    });
    childProcess.on('error', (error) => {
      reject(error);
    });
    childProcess.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command "${command} ${args.join(' ')}" exited with code ${code}.`));
      }
    });
  });
}

// Issue #10043: Fail fast before wiping outDir/web and propagate staging/packaging errors to exit code 1
async function main({
  targetArg = process.argv[2],
  srcDir,
  destDir,
  outDir = path.join(ROOT_DIR, 'packages', 'bruno-electron', 'out'),
  exec = execCommandWithOutput
} = {}) {
  const target = resolveTarget(targetArg);

  await stageElectronWeb({ srcDir, destDir });

  await fs.promises.rm(outDir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100
  });

  console.log(`Building the Electron distribution (${target})`);
  await exec('npm', ['run', `dist:${target}`, '--workspace=packages/bruno-electron']);
}

if (require.main === module) {
  main({ targetArg: process.argv[2] }).catch((error) => {
    console.error('Electron build failed:', error.message || error);
    process.exit(1);
  });
}

module.exports = { main, resolveTarget, execCommandWithOutput };
