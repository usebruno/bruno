import path from 'path';
import fs from 'fs';
import type { ElectronApplication } from '../../../playwright';
import { clearSearchIndex } from '../../../pages';
import { waitForReadyPage } from '../../../utils';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../utils/data/bru-collection';
import { version } from '../../../../packages/bruno-app/package.json';

export const CACHE_MODES = [
  { label: 'file cache off', enabled: false, tag: 'off' },
  { label: 'file cache on', enabled: true, tag: 'on' }
];

/**
 * Each pressure collection holds 7000 generated requests. With the file cache off, the v1 mount
 * dispatches one redux action per file, and in dev builds Redux Toolkit's serializable-state check
 * walks the whole store on each dispatch, so 7000 files freeze the renderer for minutes.
 */
export const PRESSURE_CACHE_MODES = [
  { ...CACHE_MODES[0], requestCount: 1500 },
  { ...CACHE_MODES[1], requestCount: 7000 }
];

export const writePreferences = (
  userDataPath: string,
  collections: string[],
  fileCacheEnabled: boolean
) => {
  fs.mkdirSync(userDataPath, { recursive: true });
  fs.writeFileSync(path.join(userDataPath, 'preferences.json'), JSON.stringify({
    lastOpenedCollections: collections,
    preferences: {
      onboarding: { hasLaunchedBefore: true, hasSeenWelcomeModal: true, lastSeenVersion: process.env.__BRUNO_APP_VERSION__ ?? version },
      cache: { file: { enabled: fileCacheEnabled } }
    }
  }));
};

type LaunchFixtures = {
  launchElectronApp: (options: { userDataPath: string }) => Promise<ElectronApplication>;
  createTmpDir: (tag?: string) => Promise<string>;
};

export const launchWithUnmountedCollections = async (
  { launchElectronApp, createTmpDir }: LaunchFixtures,
  tag: string,
  cacheMode: (typeof CACHE_MODES)[number],
  collections: string[]
) => {
  const userDataPath = await createTmpDir(`${tag}-userdata-${cacheMode.tag}`);
  writePreferences(userDataPath, collections, cacheMode.enabled);
  const app = await launchElectronApp({ userDataPath });
  const page = await waitForReadyPage(app);
  await clearSearchIndex(page);
  return { app, page };
};

const REQUESTS_PER_FOLDER = 25;

export const parseMatchCount = (text: string | null) => {
  const digits = text?.match(/\d+/);
  return digits ? Number(digits[0]) : 0;
};

export const mountingTooltip = (collectionName: string) => `"${collectionName}" is loading. Actions will be available once it's ready.`;

export const countRequestFiles = (dir: string) => fs.readdirSync(dir).filter((file) => file.endsWith('.bru')).length;

export const buildCollections = (root: string, names: string[], writeItems: (dir: string, name: string) => void) =>
  Object.fromEntries(names.map((name) => {
    const dir = path.join(root, name);
    initBruCollection(dir, name);
    writeItems(dir, name);
    return [name, dir];
  }));

export const writeYmlRequest = (dir: string, name: string, options: { seq: number; url?: string }) => {
  const { seq, url = 'https://echo.usebruno.com' } = options;
  fs.writeFileSync(
    path.join(dir, `${name}.yml`),
    `info:\n  name: ${name}\n  type: http\n  seq: ${seq}\n\nhttp:\n  method: GET\n  url: ${url}\n`
  );
};

export const initYmlCollection = (dir: string, name: string) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'opencollection.yml'), `opencollection: 1.0.0\n\ninfo:\n  name: ${name}\n`);
};

export const buildPressureCollection = (dir: string, name: string, needle: { name: string; url: string }, requestCount: number) => {
  initBruCollection(dir, name);
  for (let f = 0; f * REQUESTS_PER_FOLDER < requestCount; f += 1) {
    const folderDir = writeBruFolder(dir, `folder-${f}`, f + 1);
    const count = Math.min(REQUESTS_PER_FOLDER, requestCount - f * REQUESTS_PER_FOLDER);
    for (let r = 0; r < count; r += 1) {
      const seq = f * REQUESTS_PER_FOLDER + r + 1;
      writeBruRequest(folderDir, `request-${seq}`, { seq, url: `https://example.com/api/v1/resource/${seq}` });
    }
  }
  writeBruRequest(dir, needle.name, { seq: 1, url: needle.url });
  return dir;
};

/** Builds PressureA and PressureB under `root`, each with one uniquely named needle request. */
export const buildPressureCollections = (root: string, requestCount: number) => [
  buildPressureCollection(path.join(root, 'PressureA'), 'PressureA', {
    name: 'needle-alpha-unique',
    url: 'https://needle-alpha.unique.example/resource'
  }, requestCount),
  buildPressureCollection(path.join(root, 'PressureB'), 'PressureB', {
    name: 'needle-bravo-unique',
    url: 'https://needle-bravo.unique.example/resource'
  }, requestCount)
];
