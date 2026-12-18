import { test as baseTest, BrowserContext, ElectronApplication, Page, TestInfo } from '@playwright/test';
import { merge } from 'lodash-es';
import { startMockAppInfo, MockAppInfo } from '../servers';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { version } from '../../packages/bruno-app/package.json';

const electronAppPath = path.join(__dirname, '../../packages/bruno-electron');

const PREFERENCES_FILE = 'preferences.json';

/**
 * Default preferences for the app - preferences.json file.
 * This is overridden by the init-user-data/preferences.json file if it exists.
 *
 * Uses lodash/merge to merge the default preferences with the init-user-data/preferences.json file.
 *   - Note: arrays are merged by index, not concatenated. (e.g. lastOpenedCollections, lastOpenedWorkspaces, etc.)
 */
const defaultPreferences = {
  preferences: {
    onboarding: {
      hasLaunchedBefore: true,
      hasSeenWelcomeModal: true,
      lastSeenVersion: version
    },
    ai: {
      enabled: false
    },
    openCollection: {
      searchFolders: [],
      searchWholeComputer: false
    }
  }
};

const existsAsync = (filepath: string) => fs.promises.access(filepath).then(() => true).catch(() => false);

async function recursiveCopy(src: string, dest: string) {
  if (!await existsAsync(src)) {
    throw new Error(`${src} doesn't exist`);
  }

  const files = await fs.promises.readdir(src, {
    recursive: true,
    withFileTypes: true
  });

  for (const file of files) {
    if (!file.isFile()) continue;
    const fullPath = path.join(src, file.name);
    const fullDestPath = path.join(dest, file.name);
    await fs.promises.copyFile(fullPath, fullDestPath);
  }
}

const TRACING_OPTIONS = { screenshots: true, snapshots: true, sources: true };

// Hosts of production services a run must never reach (info service, licensing, telemetry, ...). Only the
// renderer's requests can be routed; main-process calls are kept local through their endpoint variables.
const PRODUCTION_SERVICE_HOSTS = /^https?:\/\/([a-z0-9-]+\.)*(usebruno\.com|posthog\.com)(:\d+)?\//i;

// Renderer requests to PRODUCTION_SERVICE_HOSTS in this worker, oldest first; `productionGuard` fails the test that made one
const blockedProductionRequests: string[] = [];

function isTracingEnabled(testInfo: TestInfo): boolean {
  return !!(testInfo as any)._tracing.traceOptions();
}

// Wait for the Electron app to have a ready, loaded window.
// Handles cases where the first window is slow to appear (e.g. on Windows).
export async function waitForReadyPage(app: ElectronApplication, options: { timeout?: number } = {}): Promise<Page> {
  const { timeout = 45000 } = options;

  let page: Page | null = null;
  try {
    page = await app.firstWindow();
  } catch {
    page = null;
  }

  if (!page) {
    page = await app.waitForEvent('window', { timeout });
  }

  await page.locator('[data-app-state="loaded"]').waitFor({ timeout });
  await page.waitForTimeout(200);

  return page;
}

async function usePageWithTracing(
  context: BrowserContext,
  page: Page,
  testInfo: TestInfo,
  use: (page: Page) => Promise<void>,
  options: { initTracing?: boolean; useChunks?: boolean } = {}
) {
  const { initTracing = false, useChunks = true } = options;

  if (!isTracingEnabled(testInfo)) {
    await use(page);
    return;
  }

  const tracePath = testInfo.outputPath(`trace-${testInfo.testId}.zip`);

  if (initTracing) {
    try {
      await context.tracing.start(TRACING_OPTIONS);
    } catch (e) { }
  }

  if (useChunks) {
    await context.tracing.startChunk();
    await use(page);
    try { await context.tracing.stopChunk({ path: tracePath }); } catch { }
  } else {
    await use(page);
    try { await context.tracing.stop({ path: tracePath }); } catch { }
  }

  try { await testInfo.attach('trace', { path: tracePath }); } catch { }
}

// Sentinel returned by `withTimeout` when the deadline fires before the wrapped
// promise resolves. Using a unique symbol lets callers distinguish a real
// timeout from a promise that legitimately resolved with `undefined`
// (e.g. `Promise<void>` from `app.close()`).
const WITH_TIMEOUT = Symbol('withTimeout/timeout');

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof WITH_TIMEOUT> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(WITH_TIMEOUT), ms);
    promise.then(
      (v) => {
        clearTimeout(timer); resolve(v);
      },
      () => {
        clearTimeout(timer); resolve(undefined as T);
      }
    );
  });
}

/**
 * Close an Electron app gracefully so macOS Crash Reporter doesn't fire.
 *
 * Strategy: close all BrowserWindows from inside the main process. The
 * default `window-all-closed` handler then triggers `app.quit()` →
 * `before-quit` → `will-quit` → clean exit. Helper processes (renderer/GPU)
 * shut down via the normal IPC handshake instead of detecting a broken
 * channel and aborting — that abort is what produced the "Electron quit
 * unexpectedly" dialog under the previous `app.exit(0)` approach.
 *
 * Each step is bounded so a wedged process can't burn the worker teardown
 * budget. SIGKILL is only sent if the process is genuinely still alive
 * after the graceful path has timed out.
 */
export async function closeElectronApp(app: ElectronApplication) {
  await withTimeout(
    app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.close();
      }
    }).catch(() => { /* CDP may have closed already */ }),
    3000
  );

  const closed = await withTimeout(
    app.close().catch(() => { /* already exited */ }),
    5000
  );

  if (closed === WITH_TIMEOUT) {
    try { app.process()?.kill('SIGKILL'); } catch { /* already dead */ }
  }
}

export type FakeClipboard = {
  /** The text the app last copied. Throws if nothing was copied, which is never a passing state. */
  copiedText: () => Promise<string>;
};

export type ToastLog = {
  /** Every toast raised since recording started, oldest first, dismissed ones included. */
  messages: () => Promise<string[]>;
};

export const test = baseTest.extend<
  {
    context: BrowserContext;
    page: Page;
    newPage: Page;
    pageWithUserData: Page;
    collectionFixturePath: string | null;
    workspaceFixturePath: string | null;
    installFakeClipboard: (page: Page) => Promise<FakeClipboard>;
    recordToasts: (page: Page) => Promise<ToastLog>;
    restartApp: (options?: { initUserDataPath?: string }) => Promise<ElectronApplication>;
    productionGuard: void;
  },
  {
    createTmpDir: (tag?: string) => Promise<string>;
    appInfo: MockAppInfo;
    launchElectronApp: (options?: { initUserDataPath?: string; userDataPath?: string; dotEnv?: Record<string, string>; templateVars?: Record<string, string> }) => Promise<ElectronApplication>;
    electronApp: ElectronApplication;
    reuseOrLaunchElectronApp: (options?: { initUserDataPath?: string; testFile?: string; userDataPath?: string; dotEnv?: Record<string, string>; templateVars?: Record<string, string>; closePrevious?: boolean }) => Promise<ElectronApplication>;
  }
>({
  createTmpDir: [
    async ({ }, use) => {
      const dirs: string[] = [];
      await use(async (tag?: string) => {
        // Strip characters that are illegal in Windows filenames (<>:"/\|?*) and
        // whitespace, so a descriptive tag (e.g. one derived from a test title
        // containing quotes) can't produce a path mkdtemp refuses to create.
        const safeTag = (tag || '').replace(/[<>:"/\\|?*\s]+/g, '-');
        const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `pw-${safeTag}-`));
        dirs.push(dir);
        return dir;
      });
      await Promise.all(
        dirs.map((dir) => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 }).catch((e) => e))
      );
    },
    // Teardown deletes every temp dir this worker created. On a Windows CI
    // runner that recursive delete can outlast the default 30s fixture
    // timeout and fail the job after the tests have passed.
    { scope: 'worker', timeout: 3 * 60 * 1000 }
  ],

  collectionFixturePath: async ({ createTmpDir }, use, testInfo) => {
    const testDir = path.dirname(testInfo.file);
    const fixturesDir = path.join(testDir, 'fixtures');
    // fixtures/collections — multiple named collections (subdirs with bruno.json/opencollection.yml)
    // fixtures/collection — single collection (single dir with bruno.json/opencollection.yml)
    const srcPath = [path.join(fixturesDir, 'collections'), path.join(fixturesDir, 'collection')]
      .find((p) => fs.existsSync(p));

    if (srcPath) {
      const tmpDir = await createTmpDir(path.basename(srcPath));
      await fs.promises.cp(srcPath, tmpDir, { recursive: true });
      // Normalize to forward slashes so the path is valid JSON when substituted
      // into template files (e.g. preferences.json). Windows paths with backslashes
      // produce invalid JSON escape sequences such as \U, \A, \T, etc.
      await use(tmpDir.replace(/\\/g, '/'));
    } else {
      await use(null);
    }
  },

  workspaceFixturePath: async ({ createTmpDir }, use, testInfo) => {
    const testDir = path.dirname(testInfo.file);
    // fixtures/workspace — a workspace.yml + environments/*.yml (+ optional collections/)
    // Copied to a tmp dir so tests can mutate it without affecting the source.
    const srcPath = path.join(testDir, 'fixtures', 'workspace');
    if (fs.existsSync(srcPath)) {
      const tmpDir = await createTmpDir('workspace');
      await fs.promises.cp(srcPath, tmpDir, { recursive: true });
      await use(tmpDir);
    } else {
      await use(null);
    }
  },

  // Every app this worker launches fetches notifications from here instead of appinfo.usebruno.com
  appInfo: [
    async ({ }, use) => {
      const server = await startMockAppInfo();
      await use(server);
      await server.close();
    },
    { scope: 'worker' }
  ],

  launchElectronApp: [
    async ({ playwright, createTmpDir, appInfo }, use, workerInfo) => {
      const apps: ElectronApplication[] = [];
      await use(async ({ initUserDataPath, userDataPath: providedUserDataPath, dotEnv = {}, templateVars = {} } = {}) => {
        const userDataPath = providedUserDataPath || (await createTmpDir('electron-userdata'));

        // Ensure dir exists when caller supplies their own path
        if (providedUserDataPath) {
          await fs.promises.mkdir(userDataPath, { recursive: true });
        }

        if (initUserDataPath) {
          const replacements: Record<string, string> = {
            projectRoot: path.join(__dirname, '../..').replace(/\\/g, '/'),
            ...templateVars
          };

          for (const file of await fs.promises.readdir(initUserDataPath)) {
            let content = await fs.promises.readFile(path.join(initUserDataPath, file), 'utf-8');
            content = content.replace(/{{(\w+)}}/g, (_, key) => {
              if (replacements[key]) {
                return replacements[key].replace(/\\/g, '/');
              } else {
                throw new Error(`\tNo replacement for {{${key}}} in ${path.join(initUserDataPath, file)}`);
              }
            });
            if (file === PREFERENCES_FILE) {
              content = JSON.stringify(merge({}, defaultPreferences, JSON.parse(content)), null, 2);
            }
            await fs.promises.writeFile(path.join(userDataPath, file), content, 'utf-8');
          }
        } else {
          // No initUserDataPath provided: create default preferences to skip onboarding
          // BUT only if preferences.json doesn't already exist
          const prefsPath = path.join(userDataPath, PREFERENCES_FILE);
          const prefsExist = await existsAsync(prefsPath);

          if (!prefsExist) {
            await fs.promises.writeFile(
              prefsPath,
              JSON.stringify(defaultPreferences, null, 2),
              'utf-8'
            );
          }
        }

        const app = await playwright._electron.launch({
          args: [electronAppPath, '--disable-gpu'],
          env: {
            ...process.env,
            ELECTRON_USER_DATA_PATH: userDataPath,
            DISABLE_SAMPLE_COLLECTION_IMPORT: 'true',
            PLAYWRIGHT: 'true',
            DISABLE_SINGLE_INSTANCE: 'true',
            BRUNO_INFO_ENDPOINT: appInfo.origin,
            ...dotEnv
          }
        });

        const { workerIndex } = workerInfo;
        const electronProcess = app.process();
        if (electronProcess?.stdout) {
          electronProcess.stdout.on('data', (data) => {
            process.stdout.write(data.toString().replace(/^(?=.)/gm, `[Electron #${workerIndex}] |`));
          });
        }
        if (electronProcess?.stderr) {
          electronProcess.stderr.on('data', (error) => {
            process.stderr.write(error.toString().replace(/^(?=.)/gm, `[Electron #${workerIndex}] |`));
          });
        }

        await app.context().route(PRODUCTION_SERVICE_HOSTS, (route) => {
          blockedProductionRequests.push(route.request().url());
          return route.abort('blockedbyclient');
        });

        apps.push(app);
        return app;
      });
      // Close every still-tracked app in parallel.
      // `closeElectronApp` is internally bounded, so this can't hang.
      await Promise.allSettled(apps.map((app) => closeElectronApp(app)));
    },
    { scope: 'worker' }
  ],

  electronApp: [
    async ({ launchElectronApp }, use) => {
      const app = await launchElectronApp();
      await use(app);
    },
    { scope: 'worker' }
  ],

  productionGuard: [
    async ({ }, use) => {
      const seenBefore = blockedProductionRequests.length;
      await use();
      const blocked = blockedProductionRequests.slice(seenBefore);
      if (blocked.length > 0) {
        throw new Error(
          `The app tried to reach production services (blocked): ${[...new Set(blocked)].join(', ')}. `
          + 'Point the service at a local mock (see e2e/servers) instead.'
        );
      }
    },
    { auto: true }
  ],

  // Stands in for navigator.clipboard on the given page, so a spec can assert what was copied
  // without touching the real OS clipboard, which every parallel worker shares. Takes the page
  // rather than depending on one, so it works with `page`, `pageWithUserData` and `newPage` alike.
  // The window is worker scoped and outlives the test, so the real clipboard is put back at teardown.
  installFakeClipboard: async ({ }, use) => {
    const patchedPages: Page[] = [];

    await use(async (page: Page) => {
      await page.evaluate(() => {
        const fake = {
          copied: null as string | null,
          writeText(text: string) {
            fake.copied = text;
            return Promise.resolve();
          },
          readText() {
            return Promise.resolve(fake.copied ?? '');
          }
        };
        Object.defineProperty(navigator, 'clipboard', { value: fake, configurable: true });
      });
      patchedPages.push(page);

      return {
        copiedText: async () => {
          const copied = await page.evaluate(() => (navigator.clipboard as { copied?: string }).copied);
          if (typeof copied !== 'string') {
            throw new Error('expected the app to copy text to the clipboard, but nothing was copied');
          }
          return copied;
        }
      };
    });

    // Deleting the own property put there by defineProperty unshadows the real clipboard. A page can
    // lose its execution context while still reporting open, which rejects the evaluate, so settle
    // every page independently and one failure can't leave the rest patched.
    await Promise.allSettled(
      patchedPages.map((page) => page.evaluate(() => Reflect.deleteProperty(navigator, 'clipboard')))
    );
  },

  // Logs every toast the app raises, in order, so a spec can assert which ones a flow produced
  recordToasts: async ({ }, use) => {
    const observedPages: Page[] = [];

    await use(async (page: Page) => {
      await page.getByTestId('toaster').evaluate((toaster) => {
        // Re-reading every toast on each mutation keeps the text of one that mounts empty and
        // fills in a moment later; the Map keys on the node, so a toast is logged once.
        const logged = new Map<Element, string>();
        const log = () => toaster
          .querySelectorAll('[role="status"]')
          .forEach((toast) => logged.set(toast, toast.textContent ?? ''));

        const observer = new MutationObserver(log);
        observer.observe(toaster, { childList: true, subtree: true, characterData: true });
        log();

        (window as any).__toastLog = { logged, observer };
      });
      observedPages.push(page);

      return {
        messages: () => page.evaluate(() => [...(window as any).__toastLog.logged.values()] as string[])
      };
    });

    await Promise.allSettled(
      observedPages.map((page) => page.evaluate(() => {
        (window as any).__toastLog?.observer.disconnect();
        Reflect.deleteProperty(window, '__toastLog');
      }))
    );
  },

  context: async ({ electronApp }, use, testInfo) => {
    const context = await electronApp.context();
    if (isTracingEnabled(testInfo)) {
      try {
        await context.tracing.start(TRACING_OPTIONS);
      } catch (e) { }
    }
    await use(context);
  },

  page: async ({ electronApp, context }, use, testInfo) => {
    const page = await waitForReadyPage(electronApp);
    await usePageWithTracing(context, page, testInfo, use);
  },

  newPage: async ({ launchElectronApp }, use, testInfo) => {
    const app = await launchElectronApp();
    const context = await app.context();
    const page = await waitForReadyPage(app);
    await usePageWithTracing(context, page, testInfo, use, { initTracing: true, useChunks: false });
  },

  reuseOrLaunchElectronApp: [
    async ({ launchElectronApp }, use, testInfo) => {
      const apps: Record<string, ElectronApplication> = {};
      await use(async ({ initUserDataPath, testFile, userDataPath, dotEnv = {}, templateVars = {}, closePrevious = false } = {}) => {
        const key = testFile || userDataPath || initUserDataPath;
        if (key && apps[key]) {
          if (closePrevious) {
            await closeElectronApp(apps[key]);
            delete apps[key];
          } else {
            return apps[key];
          }
        }

        // Close other cached apps to prevent resource accumulation across test files
        for (const existingKey of Object.keys(apps)) {
          if (existingKey !== key) {
            await closeElectronApp(apps[existingKey]);
            delete apps[existingKey];
          }
        }

        const app = await launchElectronApp({ initUserDataPath, userDataPath, dotEnv, templateVars });
        if (key) {
          apps[key] = app;
        }
        return app;
      });
    },
    { scope: 'worker' }
  ],

  restartApp: async ({ reuseOrLaunchElectronApp, createTmpDir, collectionFixturePath, workspaceFixturePath }, use, testInfo) => {
    await use(async ({ initUserDataPath } = {}) => {
      const testDir = path.dirname(testInfo.file);
      const defaultInitUserDataPath = path.join(testDir, 'init-user-data');

      let srcUserDataPath = initUserDataPath;
      if (!srcUserDataPath) {
        const hasInitUserData = await fs.promises.stat(defaultInitUserDataPath).catch(() => false);
        srcUserDataPath = hasInitUserData ? defaultInitUserDataPath : undefined;
      }

      // Copy init-user-data to a fresh tmp dir (same as pageWithUserData)
      const tmpAppDataDir = await createTmpDir();
      if (srcUserDataPath) {
        await recursiveCopy(srcUserDataPath, tmpAppDataDir);
      }

      const templateVars: Record<string, string> = {};
      if (collectionFixturePath) {
        templateVars.collectionPath = collectionFixturePath.split(path.sep).join('/');
      }
      if (workspaceFixturePath) {
        templateVars.workspacePath = workspaceFixturePath.split(path.sep).join('/');
      }

      // Close the previous app (from pageWithUserData) before launching a new one
      return await reuseOrLaunchElectronApp({
        initUserDataPath: tmpAppDataDir,
        testFile: testInfo.file,
        templateVars,
        closePrevious: true
      });
    });
  },

  pageWithUserData: async ({ reuseOrLaunchElectronApp, createTmpDir, collectionFixturePath, workspaceFixturePath }, use, testInfo) => {
    const testDir = path.dirname(testInfo.file);
    const initUserDataPath = path.join(testDir, 'init-user-data');

    const tmpAppDataDir = await createTmpDir();
    try {
      await recursiveCopy(initUserDataPath, tmpAppDataDir);
    } catch (err) {
      if (err instanceof Error && err.message.includes('doesn\'t exist')) {
        throw new Error(`${initUserDataPath} doesn't exist, either add one or if you don't need an initial state then use the \`page\` fixture instead of \`pageWithUserData\`.`);
      }
      throw err;
    }

    const templateVars: Record<string, string> = {};
    if (collectionFixturePath) {
      templateVars.collectionPath = collectionFixturePath.split(path.sep).join('/');
    }
    if (workspaceFixturePath) {
      templateVars.workspacePath = workspaceFixturePath.split(path.sep).join('/');
    }

    const app = await reuseOrLaunchElectronApp({ initUserDataPath: tmpAppDataDir, testFile: testInfo.file, templateVars });

    const context = await app.context();
    const page = await waitForReadyPage(app);
    await usePageWithTracing(context, page, testInfo, use, { initTracing: true });
  }
});

export * from '@playwright/test';
