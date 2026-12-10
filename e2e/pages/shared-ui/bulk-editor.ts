import { Locator } from '../../playwright';

export const buildBulkEditorLocators = (root: Locator) => {
  const bulkEditor = () => root.getByTestId('bulk-edit-editor').locator('.CodeMirror');

  return {
    bulkEditToggle: () => root.getByTestId('bulk-edit-toggle'),
    keyValueEditToggle: () => root.getByTestId('key-value-edit-toggle'),
    bulkEditor,
    bulkEditorLines: () => bulkEditor().locator('.CodeMirror-line')
  };
};
