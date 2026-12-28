import {
  test,
  expect,
  Page,
  Locator,
  ElectronApplication
} from '../../playwright';
import * as path from 'path';
import { buildRequestLocators, selectRequestPaneTab } from './pane';
import { buildDropdownLocators } from '../shared-ui/dropdown';
import { buildCodeMirrorLocators } from '../shared-ui/code-editor';
import { buildTableLocator } from '../shared-ui/table';

const buildLocators = (page: Page) => ({
  request: buildRequestLocators(page),
  dropdown: buildDropdownLocators(page),
  codeMirror: buildCodeMirrorLocators(page),
  table: buildTableLocator(page)
});

export const selectRequestBodyMode = async (page: Page, mode: string) => {
  await test.step(`Select request body mode "${mode}"`, async () => {
    await selectRequestPaneTab(page, 'Body');
    const locators = buildLocators(page);
    await locators.request.bodyModeSelector().click();
    await locators.dropdown.item(mode).click();
  });
};

export const mockBrowseFiles = async (electronApp: ElectronApplication, filePaths: string[]) => {
  await electronApp.evaluate(({ dialog }, selectedPaths: string[]) => {
    const originalShowOpenDialog = dialog.showOpenDialog;
    (globalThis as any).__browseFilesMockUsed = false;
    dialog.showOpenDialog = (async () => {
      dialog.showOpenDialog = originalShowOpenDialog;
      (globalThis as any).__browseFilesMockUsed = true;
      return {
        canceled: false,
        filePaths: selectedPaths
      };
    }) as typeof dialog.showOpenDialog;
  }, filePaths);
};

export const wasBrowseFilesMockUsed = (electronApp: ElectronApplication) =>
  electronApp.evaluate(() => (globalThis as any).__browseFilesMockUsed === true);

/**
 * Set the request body to File / Binary and pick `filePath` through the native picker.
 * @param page - The page object
 * @param electronApp - The Electron application object
 * @param filePath - Absolute path to the file to attach
 * @param contentType - Replaces the content-type Bruno auto-fills from the extension
 * @returns void
 */
export const setFileBody = async (
  page: Page,
  electronApp: ElectronApplication,
  filePath: string,
  contentType?: string
) => {
  await test.step(`Set File / Binary body to "${path.basename(filePath)}"`, async () => {
    await selectRequestBodyMode(page, 'File / Binary');

    const request = buildRequestLocators(page);
    const filePicker = buildFilePickerLocators(page);
    await request.addFileButton().click();

    const row = request.fileBodyRow();
    await mockBrowseFiles(electronApp, [filePath]);
    await filePicker.button(row).click();
    await expect(filePicker.selected(row)).toBeVisible();

    if (contentType) {
      // Typing into the prefilled cell would splice at the caret, so select all and replace.
      await request.fileBodyContentTypeEditor().click();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
      await page.keyboard.press('Backspace');
      await page.keyboard.type(contentType);
      await page.keyboard.press('Tab');
    }
  });
};

export const addMultipartFileToLastRow = async (page: Page, electronApp: ElectronApplication, filePath: string) => {
  await test.step(`Add multipart file "${path.basename(filePath)}"`, async () => {
    await mockBrowseFiles(electronApp, [filePath]);

    const table = buildLocators(page).table('multipart-form-table');
    // The last row is the empty "add" row. Capture its index now, because once
    // we set a file the table appends a new empty row — so `.last()` would jump
    // to that new row instead of staying on the one we just filled.
    let rowIndex = (await table.allRows().count()) - 1;
    const targetRow = table.allRows().nth(rowIndex);

    if (rowIndex < 0) {
      rowIndex = 0;
    }

    await expect(targetRow.getByTestId('multipart-file-upload')).toBeVisible();
    await targetRow.getByTestId('multipart-file-upload').click();
    const specificRow = table.allRows().nth(rowIndex);
    await expect(specificRow.locator('.file-value-cell')).toBeVisible({ timeout: 10000 });
    const inlineChip = specificRow.getByTestId('multipart-file-chip').filter({ hasText: path.basename(filePath) });
    const summary = specificRow.getByTestId('multipart-file-summary');
    await expect(inlineChip.or(summary)).toBeVisible();
  });
};

export const removeFirstMultipartFile = async (page: Page) => {
  await test.step('Remove first multipart file', async () => {
    const table = buildLocators(page).table('multipart-form-table');
    const firstRow = table.allRows().first();
    await expect(firstRow.locator('.file-value-cell')).toBeVisible();

    const inlineRemove = firstRow.getByTestId('multipart-file-chip-remove').first();
    const summary = firstRow.getByTestId('multipart-file-summary');

    if (await inlineRemove.count() > 0) {
      await inlineRemove.click();
    } else {
      await expect(summary).toBeVisible();
      await summary.click();
      const overflowRemove = page.getByTestId('multipart-file-overflow-remove').first();
      await expect(overflowRemove).toBeVisible();
      await overflowRemove.click();
    }
    await expect(firstRow.locator('.file-value-cell')).toHaveCount(0);
    await expect(firstRow.locator('.value-cell')).toBeVisible();
  });
};

/**
 * Read the content of the request's Body editor
 * @param page - The page object
 */
export const readRequestBody = async (page: Page): Promise<string> => {
  await selectRequestPaneTab(page, 'Body');
  const editorTestId = 'request-body-editor';
  return buildLocators(page)
    .codeMirror.byTestId(editorTestId)
    .evaluate((el: any, testId: string) => {
      const cm = el.CodeMirror;
      if (!cm) throw new Error(`CodeMirror instance not found for "${testId}"`);
      return cm.getValue();
    }, editorTestId);
};

export const setTextBody = async (page: Page, value: string) => {
  const { request } = buildLocators(page);
  await request.bodyModeSelector().click();
  await page.locator('.dropdown-item').filter({ hasText: 'Text' }).click();
  await request.bodyEditor().locator('.CodeMirror').first().click();
  await page.keyboard.type(value);
};

/**
 * Locators for the file picker used by file and multipart body fields.
 */
export const buildFilePickerLocators = (page: Page) => ({
  button: (scope?: Locator) => (scope ?? page).locator('.file-picker-btn'),
  selected: (scope?: Locator) => (scope ?? page).locator('.file-picker-selected'),
  warningTooltip: () => page.getByTestId('file-picker-warning-tooltip')
});
