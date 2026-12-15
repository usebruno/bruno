import { Page } from '../../playwright';
import { buildBulkEditorLocators } from '../shared-ui/bulk-editor';
import { buildCodeMirrorLocators, setCodeMirrorValue } from '../shared-ui/code-editor';
import { buildTableLocator } from '../shared-ui/table';
import { fillRequestHeaderValue } from './headers';

export const buildQueryParamsLocators = (page: Page) => {
  const queryParamsTable = buildTableLocator(page)('query-params-table');
  const codeMirror = buildCodeMirrorLocators(page);
  const valueByName = (name: string) => queryParamsTable.rowByName(name).getByTestId('column-value');

  return {
    table: queryParamsTable.container,
    rowByName: queryParamsTable.rowByName,
    valueByName,
    valueByNameText: (name: string) => valueByName(name).locator('.CodeMirror-line'),
    checkboxByName: queryParamsTable.rowCheckboxByName,
    newRowNameInput: () => queryParamsTable.rowNameInput(queryParamsTable.allRows().last()),
    valueEditorByName: (name: string) => codeMirror.within(valueByName(name)),
    ...buildBulkEditorLocators(page.getByTestId('request-pane'))
  };
};

export const switchQueryParamsToBulkEdit = async (page: Page) => {
  const params = buildQueryParamsLocators(page);
  await params.bulkEditToggle().click();
  await params.bulkEditor().waitFor({ state: 'visible' });
};

export const switchQueryParamsToKeyValue = async (page: Page) => {
  const params = buildQueryParamsLocators(page);
  await params.keyValueEditToggle().click();
  await params.table().waitFor({ state: 'visible' });
};

export const addQueryParam = async (page: Page, name: string, value: string) => {
  const params = buildQueryParamsLocators(page);
  await params.newRowNameInput().fill(name);
  await fillRequestHeaderValue(page, params.rowByName(name), value);
};

export const editQueryParamValue = async (page: Page, name: string, value: string) => {
  const params = buildQueryParamsLocators(page);
  await setCodeMirrorValue(params.valueEditorByName(name), value);
};

export const replaceQueryParamsInBulkEditor = async (page: Page, text: string) => {
  const params = buildQueryParamsLocators(page);
  await setCodeMirrorValue(params.bulkEditor(), text);

  const lastLine = text.split('\n').filter(Boolean).at(-1);
  if (lastLine) {
    await params.bulkEditorLines().filter({ hasText: lastLine }).waitFor({ state: 'visible' });
  }
};
