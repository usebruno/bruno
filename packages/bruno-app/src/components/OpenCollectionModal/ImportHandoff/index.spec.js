import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import toast from 'react-hot-toast';
import { importCollection, importCollectionFromZip } from 'providers/ReduxStore/slices/collections/actions';
import { isDirectory } from 'utils/filesystem';
import { readImportableFiles } from 'utils/importers/import-sources';
import openCollectionModalReducer, { importRequested } from 'providers/ReduxStore/slices/open-collection-modal';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import ImportHandoff, { useImportHandoff } from './index';

jest.mock('nanoid', () => {
  let count = 0;
  return { customAlphabet: () => () => `mock-id-${(count += 1)}` };
});
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn(), success: jest.fn() } }));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectories: jest.fn(),
  mountCollection: jest.fn(),
  openMultipleCollections: jest.fn(),
  importCollection: jest.fn(),
  importCollectionFromZip: jest.fn()
}));
jest.mock('utils/filesystem', () => ({ isDirectory: jest.fn() }));
jest.mock('utils/importers/import-sources', () => ({
  ...jest.requireActual('utils/importers/import-sources'),
  readImportableFiles: jest.fn()
}));
jest.mock('components/Sidebar/ImportCollectionLocation', () => ({
  __esModule: true,
  default: ({ rawData, format, sourceUrl, filePath, rawContent, onClose, handleSubmit }) => (
    <div data-testid="location-modal">
      <input id="collection-location" aria-label="Location" />
      <span data-testid="location-props">{JSON.stringify({ rawData, format, sourceUrl, filePath, rawContent })}</span>
      <button onClick={() => handleSubmit({ name: 'Orders', packageReport: { hasAny: true } }, '/work', { format: 'yml' })}>Import</button>
      <button onClick={() => handleSubmit({ zipFilePath: '/work/a.zip' }, '/work', { isZipImport: true })}>Import zip</button>
      <button onClick={onClose}>Cancel</button>
    </div>
  )
}));
jest.mock('components/Sidebar/BulkImportCollectionLocation', () => ({
  __esModule: true,
  default: ({ importData }) => <div data-testid="bulk-modal">{importData.filesData.length}</div>
}));
jest.mock('components/WorkspaceSidebar/ImportWorkspace', () => ({
  __esModule: true,
  default: ({ initialFile, onClose }) => (
    <div data-testid="import-workspace-modal">
      <span data-testid="import-workspace-file">{JSON.stringify(initialFile)}</span>
      <button onClick={onClose}>Close workspace import</button>
    </div>
  )
}));
jest.mock('components/Sidebar/PostmanPackageReport', () => ({
  __esModule: true,
  default: ({ collectionPath }) => <div data-testid="postman-prompt">{collectionPath}</div>
}));
jest.mock('components/ImportCollectionOverwriteModal', () => ({
  __esModule: true,
  default: ({
    isOpen, collectionName, collectionFolderName, collectionLocation,
    onOverwrite, onCreateNew, onCancel
  }) => (
    !isOpen ? null : (
      <div data-testid="overwrite-modal">
        <span data-testid="overwrite-collection-name">{collectionName}</span>
        <span data-testid="overwrite-target-path">{`${collectionLocation}/${collectionFolderName}`}</span>
        <button data-testid="import-collection-overwrite-modal-submit-btn" onClick={onOverwrite}>Overwrite</button>
        <button data-testid="import-collection-overwrite-create-new" onClick={onCreateNew}>Create new</button>
        <button data-testid="import-collection-overwrite-cancel" onClick={onCancel}>Cancel</button>
      </div>
    )
  )
}));

const closedState = openCollectionModalReducer(undefined, { type: 'init' });

const Starter = ({ loaded }) => {
  const importFrom = useImportHandoff();
  return <button onClick={() => importFrom(() => Promise.resolve(loaded))}>Start</button>;
};

const renderHandoff = (loaded) => {
  const store = configureStore({
    reducer: { openCollectionModal: openCollectionModalReducer },
    preloadedState: { openCollectionModal: { ...closedState, isOpen: true, page: OPEN_COLLECTION_PAGE.IMPORT } }
  });
  render(
    <Provider store={store}>
      <ImportHandoff>
        <Starter loaded={loaded} />
      </ImportHandoff>
    </Provider>
  );
  return store;
};

const click = (name) => act(async () => {
  fireEvent.click(screen.getByRole('button', { name }));
});

const isModalOpen = (store) => store.getState().openCollectionModal.isOpen;
const single = { rawData: { openapi: '3.0.0' }, type: 'openapi', filePath: '/work/a.yaml', rawContent: 'raw' };

describe('ImportHandoff', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    importCollection.mockReturnValue(() => Promise.resolve({ path: '/work/Orders' }));
    importCollectionFromZip.mockReturnValue(() => Promise.resolve({ path: '/work/a' }));
    isDirectory.mockResolvedValue(false);
  });

  it('closes the Open collection modal and asks where to import a single collection', async () => {
    const store = renderHandoff(single);

    await click('Start');

    expect(isModalOpen(store)).toBe(false);
    expect(screen.getByLabelText('Location')).toHaveFocus();
    expect(JSON.parse(screen.getByTestId('location-props').textContent)).toEqual({
      rawData: single.rawData,
      format: 'openapi',
      filePath: '/work/a.yaml',
      rawContent: 'raw'
    });
  });

  it('uses the bulk modal for several files', async () => {
    renderHandoff({ type: 'multiple', filesData: [{}, {}] });

    await click('Start');

    expect(screen.getByTestId('bulk-modal')).toHaveTextContent('2');
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
  });

  it('imports the files a folder search asked for', async () => {
    readImportableFiles.mockResolvedValue(single);
    const store = renderHandoff(null);
    const files = [{ path: '/work/a.yaml', name: 'a.yaml', format: 'openapi' }];

    await act(async () => {
      store.dispatch(importRequested({ files }));
    });

    expect(readImportableFiles).toHaveBeenCalledTimes(1);
    expect(readImportableFiles).toHaveBeenCalledWith(files);
    expect(store.getState().openCollectionModal.importRequest).toBeNull();
    expect(isModalOpen(store)).toBe(false);
    expect(screen.getByTestId('location-modal')).toBeInTheDocument();
  });

  it('closes the Open collection modal and hands a workspace export to the workspace import with the file selected', async () => {
    const store = renderHandoff({ type: 'workspace-zip', file: { name: 'Petstore.zip', path: '/work/Petstore.zip' } });

    await click('Start');

    expect(isModalOpen(store)).toBe(false);
    expect(JSON.parse(screen.getByTestId('import-workspace-file').textContent)).toEqual({ name: 'Petstore.zip', path: '/work/Petstore.zip' });
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();

    await click('Close workspace import');

    expect(screen.queryByTestId('import-workspace-modal')).not.toBeInTheDocument();
  });

  it('stays out of the way when nothing was loaded', async () => {
    const store = renderHandoff(null);

    await click('Start');

    expect(isModalOpen(store)).toBe(true);
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
  });

  it('imports to the chosen location, then closes and offers the package prompt', async () => {
    renderHandoff(single);
    await click('Start');

    await click('Import');

    expect(importCollection).toHaveBeenCalledWith(expect.objectContaining({ name: 'Orders' }), '/work', { format: 'yml' });
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
    expect(screen.getByTestId('postman-prompt')).toHaveTextContent('/work/Orders');
  });

  it('imports a ZIP through the ZIP import', async () => {
    renderHandoff({ rawData: { zipFilePath: '/work/a.zip', collectionName: 'a' }, type: 'bruno-zip' });
    await click('Start');

    await click('Import zip');

    expect(importCollectionFromZip).toHaveBeenCalledWith('/work/a.zip', '/work');
    expect(importCollection).not.toHaveBeenCalled();
  });

  it('shows why an import failed and keeps the location modal open', async () => {
    importCollection.mockReturnValue(() => Promise.reject(new Error('Error invoking remote method \'renderer:import-collection\': Error: Folder exists')));
    renderHandoff(single);
    await click('Start');

    await click('Import');

    expect(toast.error).toHaveBeenCalledWith('Folder exists');
    expect(screen.getByTestId('location-modal')).toBeInTheDocument();
  });

  it('reports failed import when destination does not exist but import resolves with nothing', async () => {
    isDirectory.mockResolvedValue(false);
    // reportFailedImport checks if the parent location is a directory
    isDirectory.mockImplementation((path) => Promise.resolve(path === '/work'));
    importCollection.mockReturnValue(() => Promise.resolve(undefined));
    renderHandoff(single);
    await click('Start');

    await click('Import');

    expect(isDirectory).toHaveBeenCalledWith('/work/Orders');
    expect(toast.error).toHaveBeenCalledWith('Failed to import the collection');
    expect(screen.getByTestId('location-modal')).toBeInTheDocument();
    expect(screen.queryByTestId('postman-prompt')).not.toBeInTheDocument();
  });

  it('shows the overwrite modal when the destination collection already exists', async () => {
    isDirectory.mockResolvedValue(true);
    renderHandoff(single);
    await click('Start');

    await click('Import');

    expect(screen.getByTestId('overwrite-modal')).toBeInTheDocument();
    expect(screen.getByTestId('overwrite-collection-name')).toHaveTextContent('Orders');
    expect(screen.getByTestId('overwrite-target-path')).toHaveTextContent('/work/Orders');
    expect(screen.queryByTestId('location-modal')).toBeInTheDocument();
  });

  it('starts one import when Import is pressed again before the first one finishes', async () => {
    let finishImport;
    importCollection.mockReturnValue(() => new Promise((resolve) => {
      finishImport = resolve;
    }));
    renderHandoff(single);
    await click('Start');

    await click('Import');
    await click('Import');
    expect(importCollection).toHaveBeenCalledTimes(1);

    await act(async () => finishImport({ path: '/work/Orders' }));
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
  });

  it('lets the user import again after an import fails', async () => {
    importCollection.mockReturnValueOnce(() => Promise.reject(new Error('Disk full')));
    renderHandoff(single);
    await click('Start');

    await click('Import');
    await click('Import');

    expect(importCollection).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
  });

  it('just closes when the location modal is cancelled', async () => {
    const store = renderHandoff(single);
    await click('Start');

    await click('Cancel');

    expect(screen.queryByTestId('location-modal')).not.toBeInTheDocument();
    expect(isModalOpen(store)).toBe(false);
    expect(importCollection).not.toHaveBeenCalled();
  });

  it('shows the overwrite modal when the destination collection already exists', async () => {
    isDirectory.mockResolvedValue(true);
    renderHandoff(single);
    await click('Start');

    await click('Import');

    expect(screen.getByTestId('overwrite-modal')).toBeInTheDocument();
    expect(screen.getByTestId('overwrite-collection-name')).toHaveTextContent('Orders');
    expect(screen.getByTestId('overwrite-target-path')).toHaveTextContent('/work/Orders');
    expect(screen.queryByTestId('location-modal')).toBeInTheDocument();
  });

  it('overwrites the existing collection when Overwrite is chosen', async () => {
    isDirectory.mockResolvedValue(true);
    renderHandoff(single);
    await click('Start');
    await click('Import');

    await click('Overwrite');

    expect(importCollection).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Orders' }),
      '/work',
      { format: 'yml', overwrite: true }
    );
    expect(screen.queryByTestId('overwrite-modal')).not.toBeInTheDocument();
  });

  it('creates a new collection when Create new is chosen', async () => {
    isDirectory.mockResolvedValue(true);
    renderHandoff(single);
    await click('Start');
    await click('Import');

    await click('Create new');

    expect(importCollection).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Orders' }),
      '/work',
      { format: 'yml' }
    );
    expect(importCollection).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('overwrite-modal')).not.toBeInTheDocument();
  });

  it('cancels the import when Cancel is chosen in the overwrite modal', async () => {
    isDirectory.mockResolvedValue(true);
    renderHandoff(single);
    await click('Start');
    await click('Import');

    await act(async () => {
      fireEvent.click(screen.getByTestId('import-collection-overwrite-cancel'));
    });

    expect(importCollection).not.toHaveBeenCalled();
    expect(screen.queryByTestId('overwrite-modal')).not.toBeInTheDocument();
    // Location form is preserved (still mounted, just hidden)
    expect(screen.queryByTestId('location-modal')).toBeInTheDocument();
  });
});
