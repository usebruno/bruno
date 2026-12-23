const path = require('path');
const { spawn } = require('child_process');

const CLI_BIN = path.resolve(__dirname, '..', '..', '..', 'bin', 'bru.js');

// spawnSync blocks jest's event loop, starving any in-process HTTP server → ECONNREFUSED.
// Use async spawn so the server stays responsive.
const runCli = (args, cwd, env = {}, { timeoutMs } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], { cwd, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = timeoutMs ? setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs) : null;
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`bru ${args.join(' ')} did not exit within ${timeoutMs} ms and was stopped:\n${stdout}${stderr}`));
        return;
      }
      resolve({ code, stdout, stderr });
    });
  });

/**
 * Runs the CLI against a collection under the developer sandbox and without a proxy, and throws on a
 * non-zero exit so a broken run cannot read as a pass.
 *
 * @param {string} collectionDir - Directory to run from
 * @param {string[]} args - CLI arguments, starting with the command
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
const runCollection = async (collectionDir, args) => {
  const result = await runCli([...args, '--sandbox', 'developer', '--noproxy'], collectionDir);

  if (result.code !== 0) {
    throw new Error(
      `CLI exited with code ${result.code}.\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
    );
  }

  return result;
};

module.exports = { CLI_BIN, runCli, runCollection };
