import type { FullConfig } from '@playwright/test';
import { getBuild } from './builds';

/** Playwright global setup: gets the app `BRUNO_APP` names once per run; the workers inherit the variables set here. */
export default async function globalSetup(config: FullConfig) {
  if (!process.env.BRUNO_APP) {
    config.metadata.app = 'source (this checkout)';
    return;
  }

  const { executablePath, version, source } = await getBuild(process.env.BRUNO_APP);
  process.env.BRUNO_APP_EXECUTABLE = executablePath;
  process.env.BRUNO_APP_VERSION = version;
  console.log(`[builds] testing ${source}, version ${version}: ${executablePath}`);

  // Kept in the JSON, blob and HTML reports, so a result names the app it tested
  Object.assign(config.metadata, { app: source, appVersion: version, appPath: executablePath });
}
