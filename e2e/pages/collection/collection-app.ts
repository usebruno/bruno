import { Page } from '../../playwright';
import { buildRequestTabsLocators } from '../app-shell/tabs';

/**
 * Collection app editor. The "Migrate to YML" pill, modal and drafts step live in migrate-to-yml.ts.
 */
export const buildCollectionAppLocators = (page: Page) => {
  const activeAppSlot = () => page.getByTestId('app-preview-slot').filter({ visible: true });

  return {
    emptyStateAddCodeButton: () => activeAppSlot().getByTestId('empty-app-state').getByTestId('empty-app-add-code'),
    codeView: () => activeAppSlot().getByTestId('collection-app-code'),
    codeEditor: () => activeAppSlot().getByTestId('collection-app-code-editor').locator('.CodeMirror'),
    previewWebview: () => activeAppSlot().getByTestId('collection-app-preview').locator('webview'),
    viewToggle: (view: 'code' | 'preview') => activeAppSlot().getByTestId(`collection-app-view-${view}`)
  };
};

/**
 * Click "Add app code" on an empty collection app and wait for its Code view.
 */
export const addCollectionAppCodeFromEmptyState = async (page: Page) => {
  const collectionApp = buildCollectionAppLocators(page);
  await collectionApp.emptyStateAddCodeButton().click();
  await collectionApp.codeView().waitFor({ state: 'visible' });
};

/**
 * Sets the active app's code without saving, and waits for the tab to show the unsaved edit.
 * The code must differ from what the app already holds.
 */
export const setCollectionAppCode = async (page: Page, code: string) => {
  const collectionApp = buildCollectionAppLocators(page);
  await collectionApp.viewToggle('code').click();
  const editor = collectionApp.codeEditor();
  await editor.waitFor({ state: 'visible' });
  await editor.evaluate((el, val) => {
    const cm = (el as any).CodeMirror;
    if (cm) cm.setValue(val);
  }, code);
  // The edit reaches the tab on its next render, and the save shortcut acts on what the tab
  // last rendered. Pressing it before that render saves nothing.
  await buildRequestTabsLocators(page).activeTabDirty().waitFor({ state: 'visible' });
};

/**
 * Document URL of the active collection app's webview.
 */
export const getCollectionAppWebviewSrc = async (page: Page): Promise<string> => {
  const webview = buildCollectionAppLocators(page).previewWebview();
  if ((await webview.count()) === 0) return '';
  return (await webview.getAttribute('src')) || '';
};

/**
 * Evaluate `code` inside the active collection app's webview guest.
 */
export const evalInCollectionAppGuest = async (page: Page, electronApp: ElectronApplication, code: string): Promise<unknown> => {
  let src: string;
  try {
    src = await getCollectionAppWebviewSrc(page);
  } catch {
    return undefined;
  }
  if (!src) return undefined;
  return electronApp.evaluate(
    async ({ webContents }, { src: wanted, code: c }) => {
      const guest = webContents.getAllWebContents().find((wc) => {
        try {
          return wc.getType() === 'webview' && wc.getURL() === wanted;
        } catch {
          return false;
        }
      });
      if (!guest) return undefined;
      return await guest.executeJavaScript(c, true);
    },
    { src, code }
  );
};
