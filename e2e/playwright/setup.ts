import type { FullConfig } from '@playwright/test';
import { fetchBuild, isSourceApp } from './builds';

/**
 * Playwright global setup: when `BRUNO_APP` names a build (see builds.ts), fetch it once per run and
 * hand its path to the workers, which inherit environment variables set here.
 */
export default async function globalSetup(config: FullConfig) {
  const spec = process.env.BRUNO_APP;
  if (isSourceApp(spec)) {
    config.metadata.app = 'source (this checkout)';
    return;
  }

  const app = await fetchBuild(spec as string);
  process.env.BRUNO_APP_EXECUTABLE = app.executablePath;
  if (app.version) process.env.BRUNO_APP_VERSION = app.version;

  const origin = app.repo ? `${app.repo}@${app.tag}` : 'local build';
  console.log(`[builds] testing ${origin}, version ${app.version ?? 'unknown'}: ${app.executablePath}`);

  // Kept in the JSON, blob and HTML reports (the HTML report lists them when its URL ends in #?show-metadata-other),
  // so a result names the build it tested
  config.metadata.app = origin;
  config.metadata.appVersion = app.version ?? 'unknown';
  config.metadata.appPath = app.executablePath;
}
