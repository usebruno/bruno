import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { ThemeProvider } from 'providers/Theme';
import { updateResponseExampleMultipartFormParams } from 'providers/ReduxStore/slices/collections';
import { browseFiles } from 'providers/ReduxStore/slices/collections/actions';
import ResponseExampleMultipartFormParams from './index';

jest.mock('platform', () => ({ os: { family: 'Windows' } }));
jest.mock('react-redux', () => ({
  useDispatch: () => (action) => action,
  useSelector: () => undefined
}));
jest.mock('react-hot-toast', () => jest.fn());
jest.mock('providers/ReduxStore/slices/collections', () => ({ updateResponseExampleMultipartFormParams: jest.fn() }));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({ browseFiles: jest.fn() }));
jest.mock('providers/ReduxStore/slices/tabs', () => ({}));
jest.mock('components/MultiLineEditor', () => () => null);
jest.mock('components/SingleLineEditor', () => () => null);
jest.mock('components/MultipartFileChipsCell', () => ({ onAdd }) => <button onClick={onAdd}>Add file</button>);
jest.mock('components/EditableTable', () => ({ columns, rows }) => {
  const valueColumn = columns.find((column) => column.key === 'value');
  return rows.map((row) => (
    <div key={row.uid}>{valueColumn.render({ row, value: row.value, onChange: () => {} })}</div>
  ));
});

const collection = { uid: 'collection', pathname: 'C:\\collection' };
const multipartForm = [{ uid: 'param', name: 'upload', type: 'file', value: ['files\\a.txt'], enabled: true }];
const item = { uid: 'item', examples: [{ uid: 'example', request: { body: { multipartForm } } }] };

const addFile = (pickedPath) => {
  browseFiles.mockResolvedValue([pickedPath]);
  render(
    <ThemeProvider>
      <ResponseExampleMultipartFormParams item={item} collection={collection} exampleUid="example" editMode />
    </ThemeProvider>
  );
  fireEvent.click(screen.getByText('Add file'));
};

const savedFiles = () => updateResponseExampleMultipartFormParams.mock.calls[0][0].params[0].value;

describe('ResponseExampleMultipartFormParams', () => {
  it('does not add a file already stored with Windows separators', async () => {
    addFile('C:\\collection\\files\\a.txt');

    await waitFor(() => expect(updateResponseExampleMultipartFormParams).toHaveBeenCalled());
    expect(savedFiles()).toEqual(['files\\a.txt']);
    expect(toast).toHaveBeenCalledWith('"a.txt" is already added');
  });

  it('stores a new file with forward slashes and keeps existing values as they are', async () => {
    addFile('C:\\collection\\files\\b.txt');

    await waitFor(() => expect(updateResponseExampleMultipartFormParams).toHaveBeenCalled());
    expect(savedFiles()).toEqual(['files\\a.txt', 'files/b.txt']);
  });
});
