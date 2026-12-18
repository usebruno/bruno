import { execFileSync } from 'child_process';
import type { FullConfig } from '@playwright/test';
import { getBuild } from './builds';

// Since Electron 42 the binary downloads on first use instead of at `npm install`. With a fresh
// node_modules, parallel workers launching Electron at once each start that download and extract
// into the same node_modules/electron/dist, which fails with file-sharing errors on Windows and
// `spawn ETXTBSY` on Linux. Installing it here, once and before any worker starts, removes the race.
// The installer exits straight away when the matching binary is already present.
const installElectron = () => {
  // Electron launches the binary at this path without downloading, so there is nothing to install.
  if (process.env.ELECTRON_OVERRIDE_DIST_PATH) return;

  execFileSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit' });
};

/** Playwright global setup: gets the app `BRUNO_APP` names once per run; the workers inherit the variables set here. */
export default async function globalSetup(config: FullConfig) {
  // A built app runs its own Electron, so only the checkout needs the one in node_modules
  if (!process.env.BRUNO_APP) {
    config.metadata.app = 'source (this checkout)';
    installElectron();
    return;
  }

  const { executablePath, version, source } = await getBuild(process.env.BRUNO_APP);
  process.env.BRUNO_APP_EXECUTABLE = executablePath;
  process.env.BRUNO_APP_VERSION = version;
  console.log(`[builds] testing ${source}, version ${version}: ${executablePath}`);

  // Kept in the JSON, blob and HTML reports, so a result names the app it tested
  Object.assign(config.metadata, { app: source, appVersion: version, appPath: executablePath });
}
