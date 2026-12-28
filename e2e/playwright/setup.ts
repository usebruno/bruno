import { execFileSync } from 'child_process';

// Since Electron 42 the binary downloads on first use instead of at `npm install`. With a fresh
// node_modules, parallel workers launching Electron at once each start that download and extract
// into the same node_modules/electron/dist, which fails with file-sharing errors on Windows and
// `spawn ETXTBSY` on Linux. Installing it here, once and before any worker starts, removes the race.
// The installer exits straight away when the matching binary is already present.
const globalSetup = () => {
  // Electron launches the binary at this path without downloading, so there is nothing to install.
  if (process.env.ELECTRON_OVERRIDE_DIST_PATH) return;

  execFileSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit' });
};

export default globalSetup;
