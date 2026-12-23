import { expect, Page, Locator } from '../../playwright';
import { buildRequestLocators } from './pane';
import { openCollectionSettings, selectCollectionPaneTab } from '../collection/settings';
import { openFolderSettings, selectfolderPaneTab } from '../folder/settings';
import { saveSettings } from '../shared-ui/settings-pane';

/**
 * Type a header name into an EditableTable Name cell (CodeMirror).
 */
export const fillRequestHeaderName = async (page: Page, row: Locator, name: string) => {
  const nameEditor = row.getByTestId('column-name').locator('.CodeMirror');
  await nameEditor.click();
  await page.keyboard.type(name);
};

/**
 * Type a header value into an EditableTable Value cell (CodeMirror).
 */
export const fillRequestHeaderValue = async (page: Page, row: Locator, value: string) => {
  const valueEditor = row.getByTestId('column-value').locator('.CodeMirror');
  await valueEditor.click();
  await page.keyboard.type(value);
};

/**
 * Append lines to the request Headers bulk editor by typing, leaving the existing text in place.
 */
export const appendRequestHeadersToBulkEditor = async (page: Page, lines: string[]) => {
  const { headers } = buildRequestLocators(page);
  const editor = headers.bulkEditor();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(`\n${lines.join('\n')}`, { delay: 5 });
};

/**
 * Reveal the Inherited Headers accordion (hidden by default) and return header locators.
 */
export const showInheritedHeaders = async (page: Page) => {
  const { headers } = buildRequestLocators(page);
  await headers.toggleInherited().click();
  await expect(headers.toggleInherited()).toHaveText('Hide Additional Headers');
  return headers;
};

export const readStoredInheritedAccordionState = (page: Page) =>
  page.evaluate(async () => {
    const request = <T>(idbRequest: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      idbRequest.onsuccess = () => resolve(idbRequest.result);
      idbRequest.onerror = () => reject(idbRequest.error);
    });
    const db = await request(indexedDB.open('bruno-indexdb-storage'));
    try {
      if (!db.objectStoreNames.contains('entries')) return { showKeys: [], expandKeys: [], showValue: null };
      const store = db.transaction('entries').objectStore('entries');
      const keys = (await request(store.getAllKeys())).map(String);
      const showKeys = keys.filter((key) => key.includes('request-show-default-headers-'));
      const expandKeys = keys.filter((key) => key.includes('request-default-headers-expanded-'));
      const showValue = showKeys[0] ? await request(store.get(showKeys[0])) : null;
      return { showKeys, expandKeys, showValue };
    } finally {
      db.close();
    }
  });

type SettingsHeaderScope = 'collection' | 'folder';

const setSettingsHeadersBulk = async (page: Page, headersText: string, scope: SettingsHeaderScope) => {
  const content = page.getByTestId(`${scope}-settings-content`);

  await content.getByTestId('bulk-edit-toggle').click();
  const editor = content.locator('.CodeMirror').first();
  await expect(editor).toBeVisible();
  await editor.evaluate((el, text) => {
    const cm = (el as { CodeMirror?: { setValue: (value: string) => void } }).CodeMirror;
    if (!cm) throw new Error('No CodeMirror in settings headers bulk editor');
    cm.setValue(text);
  }, headersText);
  await content.getByTestId('key-value-edit-toggle').click();
  await saveSettings(page, scope);
};

/**
 * Write collection headers via Bulk Edit and save.
 */
export const seedCollectionHeaders = async (page: Page, collectionName: string, headersText: string) => {
  await openCollectionSettings(page, collectionName);
  await selectCollectionPaneTab(page, 'headers');
  await setSettingsHeadersBulk(page, headersText, 'collection');
};

/**
 * Write folder headers via Bulk Edit and save.
 */
export const seedFolderHeaders = async (
  page: Page,
  collectionName: string,
  folderName: string,
  headersText: string
) => {
  await openFolderSettings(page, collectionName, folderName);
  await selectfolderPaneTab(page, 'headers');
  await setSettingsHeadersBulk(page, headersText, 'folder');
};
