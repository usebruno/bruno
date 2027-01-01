import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import { browseFiles } from 'providers/ReduxStore/slices/collections/actions';
import FilePickerEditor from './index';

jest.mock('platform', () => ({ os: { family: 'Windows' } }));
jest.mock('react-redux', () => ({
  useDispatch: () => (action) => action,
  useSelector: () => undefined
}));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({ browseFiles: jest.fn() }));
jest.mock('hooks/useMissingFileCheck', () => () => ({ status: 'ready', missingPaths: [] }));

const collection = { pathname: 'C:\\collection' };

const renderPicker = (props) =>
  render(
    <ThemeProvider>
      <FilePickerEditor collection={collection} onChange={jest.fn()} {...props} />
    </ThemeProvider>
  );

describe('FilePickerEditor', () => {
  it.each([
    ['inside', 'C:\\collection\\files\\a.txt', 'files/a.txt'],
    ['outside', 'D:\\files\\a.txt', 'D:/files/a.txt']
  ])('returns a forward-slash path for a file %s the collection', async (_location, pickedPath, expectedPath) => {
    browseFiles.mockResolvedValue([pickedPath]);
    const onChange = jest.fn();
    renderPicker({ isSingleFilePicker: true, value: '', onChange });

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expectedPath));
  });

  it('shows only the file name of a path stored with Windows separators', () => {
    renderPicker({ isSingleFilePicker: true, value: 'files\\a.txt' });

    expect(screen.getByText('a.txt')).toBeInTheDocument();
  });
});
