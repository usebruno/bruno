import { randomUUID } from 'crypto';
import { test, expect, Page, Locator, closeElectronApp } from '../../playwright';
import {
  buildCommonLocators,
  buildCodeMirrorLocators,
  buildPreferencesLocators,
  closeAllCollections,
  closePreferences,
  createCollection,
  createRequest,
  openPreferences,
  selectPreferencesTab,
  selectRequestBodyMode,
  selectRequestPaneTab,
  selectThemeMode,
  setCodeMirrorEditorValue
} from '../../pages';
import { showInheritedHeaders } from '../../pages/request/headers';
import {
  fillLocalStorage,
  listLocalStorageKeys,
  readLocalStorageValue,
  readLocalStorageValuesByKeyFragment,
  removeLocalStorageKeys,
  tryLocalStorageWrite,
  waitForReadyPage,
  writeLocalStorageEntries
} from '../../utils';

const BODY_EDITOR_TEST_ID = 'request-body-editor';

const JSON_BODY = JSON.stringify(
  {
    user: { id: 1, name: 'Alice', email: 'alice@example.com' },
    items: [
      { sku: 'A-001', qty: 1 },
      { sku: 'A-002', qty: 2 }
    ]
  },
  null,
  2
);

const THEME_LABELS: Record<string, 'Light' | 'Dark' | 'System'> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System'
};

const foldLine = async (editor: Locator, line: number) =>
  editor.evaluate((el, l) => {
    const cm = (el as any).CodeMirror;
    const lineText = cm.getLine(l) ?? '';
    cm.foldCode({ line: l, ch: lineText.length }, null, 'fold');
  }, line);

const openRequestHeaders = async (page: Page, createTmpDir: (tag?: string) => Promise<string>, name: string) => {
  await createCollection(page, name, await createTmpDir(name));
  await createRequest(page, 'request-1', name, { url: 'https://example.com' });
  await selectRequestPaneTab(page, 'Headers');
  return showInheritedHeaders(page);
};

test.describe('When localStorage is full (QuotaExceededError)', () => {
  let fillerPrefix: string;
  let pageErrors: string[];
  const recordPageError = (error: Error) => pageErrors.push(`${error.name}: ${error.message}`);

  const fillStorage = async (page: Page) => {
    await test.step('Fill localStorage to its limit with untracked persisted:: filler keys', async () => {
      const written = await fillLocalStorage(page, fillerPrefix);
      expect(written).toBeGreaterThan(0);
      expect(await tryLocalStorageWrite(page, `${fillerPrefix}probe`, 'x')).toBe('QuotaExceededError');
    });
    return listLocalStorageKeys(page, fillerPrefix);
  };

  const expectAppNotCrashed = async (page: Page) => {
    await expect(buildCommonLocators(page).appCrashScreen()).toHaveCount(0);
    expect(pageErrors.filter((message) => message.includes('QuotaExceededError'))).toEqual([]);
  };

  test.beforeEach(async ({ page }) => {
    fillerPrefix = `persisted::${randomUUID()}::filler`;
    pageErrors = [];
    page.on('pageerror', recordPageError);
  });

  test.afterEach(async ({ page }) => {
    page.off('pageerror', recordPageError);
    await removeLocalStorageKeys(page, fillerPrefix);
    if (await buildCommonLocators(page).appCrashScreen().isVisible()) {
      await page.reload();
      await page.locator('[data-app-state="loaded"]').waitFor();
    }
    await closeAllCollections(page);
  });

  test('saves a persisted:: value by evicting the app\'s least recently used persisted:: keys instead of crashing', async ({ page, createTmpDir }) => {
    const headers = await openRequestHeaders(page, createTmpDir, 'ls-quota-persisted');
    await expect(headers.requestSectionToggle()).toHaveAttribute('aria-expanded', 'true');
    const fillerKeys = await fillStorage(page);

    await test.step('Collapse the Headers section (writes a new persisted:: key)', async () => {
      await headers.requestSectionToggle().click();
      await expect(headers.requestSectionToggle()).toHaveAttribute('aria-expanded', 'false');
    });

    await test.step('App has not crashed', async () => {
      await expectAppNotCrashed(page);
    });

    await test.step('Collapsed state is saved and filler keys are untouched', async () => {
      await expect.poll(() => readLocalStorageValuesByKeyFragment(page, '::request-headers-expanded-')).toEqual(['false']);
      expect(await listLocalStorageKeys(page, fillerPrefix)).toEqual(fillerKeys);
    });
  });

  test('saves a non-persisted value (theme) by evicting the app\'s least recently used persisted:: keys instead of crashing', async ({ page, createTmpDir }) => {
    await openRequestHeaders(page, createTmpDir, 'ls-quota-theme');
    const storedTheme = await readLocalStorageValue(page, 'bruno.theme');
    const originalTheme = THEME_LABELS[storedTheme ? JSON.parse(storedTheme) : 'system'];

    await openPreferences(page);
    await selectPreferencesTab(page, 'Themes');
    await selectThemeMode(page, 'Dark');
    const fillerKeys = await fillStorage(page);

    try {
      await test.step('Switch the theme from Dark to System (a longer value)', async () => {
        const system = buildPreferencesLocators(page).themes.modeOption('System');
        await system.click();
        await expect(system).toHaveClass(/selected/);
      });

      await test.step('App has not crashed', async () => {
        await expectAppNotCrashed(page);
      });

      await test.step('Theme is saved and filler keys are untouched', async () => {
        await expect.poll(() => readLocalStorageValue(page, 'bruno.theme')).toBe('"system"');
        expect(await listLocalStorageKeys(page, fillerPrefix)).toEqual(fillerKeys);
      });
    } finally {
      await removeLocalStorageKeys(page, fillerPrefix);
      if (await buildPreferencesLocators(page).themes.modeOption(originalTheme).isVisible()) {
        await selectThemeMode(page, originalTheme);
        await closePreferences(page);
      }
    }
  });

  test('saving CodeEditor fold state does not crash the app', async ({ page, createTmpDir }) => {
    await createCollection(page, 'ls-quota-editor', await createTmpDir('ls-quota-editor'));
    await createRequest(page, 'request-1', 'ls-quota-editor', { url: 'https://example.com', method: 'POST' });
    await selectRequestBodyMode(page, 'JSON');
    await setCodeMirrorEditorValue(page, BODY_EDITOR_TEST_ID, JSON_BODY);
    const bodyEditor = buildCodeMirrorLocators(page).byTestId(BODY_EDITOR_TEST_ID);

    await foldLine(bodyEditor, 1);
    await expect(bodyEditor.locator('.CodeMirror-foldmarker')).toHaveCount(1);
    await fillStorage(page);

    await test.step('Fold a second block, then switch to Headers and back (both save editor state)', async () => {
      await foldLine(bodyEditor, 6);
      await expect(bodyEditor.locator('.CodeMirror-foldmarker')).toHaveCount(2);
      await page.waitForTimeout(500);
      await selectRequestPaneTab(page, 'Headers');
      await selectRequestPaneTab(page, 'Body');
    });

    await test.step('App has not crashed and the body editor is shown again', async () => {
      await expect(buildCodeMirrorLocators(page).byTestId(BODY_EDITOR_TEST_ID)).toBeVisible();
      await expectAppNotCrashed(page);
    });
  });
});

test('clears persisted:: keys on the next start after an exit that skips the quit flow', async ({ launchElectronApp, createTmpDir }) => {
  const userDataPath = await createTmpDir('ls-startup-clear');
  const persistedPrefix = `persisted::${randomUUID()}::`;
  const markerKey = 'bruno.e2e.startupClearMarker';

  const firstApp = await launchElectronApp({ userDataPath });
  const firstPage = await waitForReadyPage(firstApp);

  await test.step('Write two persisted:: keys and one non-persisted marker key', async () => {
    await writeLocalStorageEntries(firstPage, {
      [`${persistedPrefix}a`]: '1',
      [`${persistedPrefix}b`]: '2',
      [markerKey]: 'kept'
    });
    expect(await listLocalStorageKeys(firstPage, persistedPrefix)).toHaveLength(2);
  });

  await test.step('Exit with app.exit(0), skipping the quit flow', async () => {
    await Promise.all([
      firstPage.waitForEvent('close'),
      firstApp.evaluate(({ app }) => app.exit(0)).catch(() => {})
    ]);
    await closeElectronApp(firstApp);
  });

  const secondApp = await launchElectronApp({ userDataPath });
  try {
    const secondPage = await waitForReadyPage(secondApp);

    await test.step('Non-persisted marker key survives the restart', async () => {
      expect(await readLocalStorageValue(secondPage, markerKey)).toBe('kept');
    });

    await test.step('All persisted:: keys are cleared on start', async () => {
      expect(await listLocalStorageKeys(secondPage, persistedPrefix)).toEqual([]);
    });
  } finally {
    await closeElectronApp(secondApp);
  }
});
