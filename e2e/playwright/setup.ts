import { execFileSync } from 'node:child_process';
import type { FullConfig } from '@playwright/test';
import { getBuild } from './builds';

/** Playwright global setup: gets the app `BRUNO_APP` names once per run; the workers inherit the variables set here. */
export default async function globalSetup(config: FullConfig) {
  if (!process.env.BRUNO_APP) {
    config.metadata.app = 'source (this checkout)';

    // Since Electron 42 the binary downloads on first use instead of at `npm install`. With a fresh
    // node_modules, parallel workers launching Electron at once each start that download and extract
    // into the same node_modules/electron/dist, which fails with file-sharing errors on Windows and
    // `spawn ETXTBSY` on Linux. Installing it here, once and before any worker starts, removes the race.
    // The installer exits straight away when the matching binary is already present, and
    // ELECTRON_OVERRIDE_DIST_PATH launches the binary at that path without downloading.
    if (!process.env.ELECTRON_OVERRIDE_DIST_PATH) {
      execFileSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit' });
    }
    return;
  }

  // A built app runs its own Electron, so nothing is installed for it
  const { executablePath, version, source } = await getBuild(process.env.BRUNO_APP);
  process.env.BRUNO_APP_EXECUTABLE = executablePath;
  process.env.BRUNO_APP_VERSION = version;
  console.log(`[builds] testing ${source}, version ${version}: ${executablePath}`);

  // Kept in the JSON, blob and HTML reports, so a result names the app it tested
  Object.assign(config.metadata, { app: source, appVersion: version, appPath: executablePath });
}
