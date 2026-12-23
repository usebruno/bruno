import { test, expect, Page, ElectronApplication } from '../../playwright';
import { buildCodeMirrorLocators } from '../shared-ui/code-editor';
import { buildTableLocator } from '../shared-ui/table';
import { mockBrowseFiles } from './body';

/**
 * Locators for the multipart form table on the request Body tab.
 * Wide columns render one chip per file; a narrow column collapses them to an "N files" summary.
 */
export const buildMultipartFormLocators = (page: Page) => {
  const table = buildTableLocator(page)('multipart-form-table');

  const codeMirror = buildCodeMirrorLocators(page);

  return {
    contentTypeHeader: table.container().getByText('Content-Type', { exact: true }),
    valueResizeHandle: page.getByTestId('multipart-form-table-resize-handle-value'),
    textValue: (key: string | number) => {
      const row = typeof key === 'string' ? table.rowByName(key) : table.row(key);
      const cell = row.getByTestId('multipart-value');
      const editor = cell.getByTestId('multipart-value-editor');
      const mirror = codeMirror.within(editor);
      return {
        cell,
        editor,
        preview: cell.getByTestId('multipart-value-preview'),
        scroller: mirror.locator('.CodeMirror-scroll'),
        horizontalBar: mirror.locator('.CodeMirror-hscrollbar'),
        verticalBar: mirror.locator('.CodeMirror-vscrollbar'),
        lastLine: mirror.locator('.CodeMirror-code .CodeMirror-line').last()
      };
    },
    uploadButton: (rowIndex: number) => table.row(rowIndex).getByTestId('multipart-file-upload'),
    // .first() keeps toBeVisible strict when several chips are on screen.
    selectedFiles: (rowIndex: number) => {
      const row = table.row(rowIndex);
      return row.getByTestId('multipart-file-chip').or(row.getByTestId('multipart-file-summary')).first();
    },
    fieldName: (rowIndex: number) => table.row(rowIndex).getByTestId('column-name').getByRole('textbox')
  };
};

/**
 * Choose files for the empty multipart row at `rowIndex` and name that field.
 */
export const selectMultipartFiles = async (
  page: Page,
  electronApp: ElectronApplication,
  filePaths: string[],
  fieldName: string,
  rowIndex = 0
) => {
  await test.step('Multi-select the files onto one form field', async () => {
    const form = buildMultipartFormLocators(page);
    await mockBrowseFiles(electronApp, filePaths);
    await form.uploadButton(rowIndex).click();
    await expect(form.selectedFiles(rowIndex)).toBeVisible();
    await form.fieldName(rowIndex).fill(fieldName);
  });
};
