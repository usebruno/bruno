import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import { ThemeProvider } from 'providers/Theme';
import CreateMockServerModal from './index';
import { browseMockServerSpec } from 'providers/ReduxStore/slices/mock-server/actions';
import { loadMockResponsesFromSpec } from 'providers/ReduxStore/slices/mock-server/index';
import { createMockServerInstance, saveMockServerInstance } from 'utils/mock-server/mock-server-instances';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn(),
  shallowEqual: (a, b) => a === b
}));

jest.mock('react-hot-toast', () => ({
  error: jest.fn(),
  success: jest.fn()
}));

jest.mock('components/Portal', () => ({ children }) => <div>{children}</div>);

jest.mock('components/Modal', () => ({ children, handleConfirm, handleCancel, confirmText, confirmDisabled }) => (
  <div>
    {children}
    <button type="button" data-testid="modal-submit-btn" onClick={handleConfirm} disabled={confirmDisabled}>
      {confirmText || 'Create'}
    </button>
    <button type="button" onClick={handleCancel}>Cancel</button>
  </div>
));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  mountCollection: jest.fn(() => Promise.resolve())
}));

jest.mock('providers/ReduxStore/slices/mock-server/actions', () => ({
  browseMockServerSpec: jest.fn(() => ({ type: 'browse-spec' }))
}));

jest.mock('providers/ReduxStore/slices/mock-server/index', () => ({
  generateMockResponsesFromSpec: jest.fn(),
  loadMockResponses: jest.fn(),
  loadMockResponsesFromSpec: jest.fn(),
  syncMockResponsesFromExamples: jest.fn()
}));

jest.mock('utils/mock-server/mock-server-instances', () => {
  const actual = jest.requireActual('utils/mock-server/mock-server-instances');
  return {
    ...actual,
    suggestAvailableMockServerPort: jest.fn().mockResolvedValue(4000),
    checkMockServerPortAvailable: jest.fn().mockResolvedValue({ available: true }),
    createMockServerInstance: jest.fn(),
    saveMockServerInstance: jest.fn(),
    openMockServerDashboard: jest.fn(),
    updateMockServerTabName: jest.fn()
  };
});

const collection = {
  uid: 'col-1',
  name: 'Shop API',
  pathname: '/tmp/shop',
  mountStatus: 'mounted'
};

const apiSpec = {
  uid: 'spec-1',
  name: 'Petstore',
  pathname: '/tmp/pet.yaml',
  filename: 'pet.yaml'
};

const storeState = {
  collections: { collections: [collection] },
  apiSpec: { apiSpecs: [apiSpec] },
  workspaces: {
    activeWorkspaceUid: 'ws-1',
    workspaces: [{
      uid: 'ws-1',
      collections: [{ path: '/tmp/shop' }],
      apiSpecs: [{ path: '/tmp/pet.yaml' }]
    }]
  },
  mockServer: { instancesByWorkspace: { 'ws-1': [] } }
};

const renderModal = (props = {}, state = storeState) => {
  useSelector.mockImplementation((selector) => selector(state));
  return render(
    <ThemeProvider>
      <CreateMockServerModal onClose={jest.fn()} {...props} />
    </ThemeProvider>
  );
};

const emptyWorkspaceState = {
  ...storeState,
  apiSpec: { apiSpecs: [] },
  workspaces: {
    activeWorkspaceUid: 'ws-1',
    workspaces: [{ uid: 'ws-1', collections: [], apiSpecs: [] }]
  }
};

const specServer = {
  uid: 'ms-1',
  workspaceUid: 'ws-1',
  name: 'Pets',
  sourceType: 'spec',
  specPath: '/tmp/pet.yaml',
  port: 4000,
  globalDelay: 0
};

describe('CreateMockServerModal validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useDispatch.mockReturnValue(jest.fn(() => Promise.resolve()));
  });

  it('does not show a name error while typing, then clears it after Create once the name is filled', async () => {
    renderModal();

    fireEvent.click(screen.getByTestId('mock-server-source-manual'));
    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: 'x' } });
    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: '' } });
    expect(screen.queryByText('Name is required')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('modal-submit-btn'));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('mock-server-name-input'), {
      target: { value: 'Standalone Server' }
    });
    await waitFor(() => {
      expect(screen.queryByText('Name is required')).not.toBeInTheDocument();
    });
  });

  it('clears the collection error when a collection is selected after Create', async () => {
    renderModal();

    fireEvent.change(screen.getByTestId('mock-server-name-input'), {
      target: { value: 'Collection Server' }
    });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));
    expect(await screen.findByText('Collection is required')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('mock-server-collection-select'), {
      target: { value: 'col-1' }
    });
    await waitFor(() => {
      expect(screen.queryByText('Collection is required')).not.toBeInTheDocument();
    });
  });

  it('updates required-field errors after an invalid Create when switching to an API spec', async () => {
    renderModal();

    fireEvent.change(screen.getByTestId('mock-server-name-input'), {
      target: { value: 'Spec Server' }
    });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));
    expect(await screen.findByText('Collection is required')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-server-source-spec'));
    await waitFor(() => {
      expect(screen.queryByText('Collection is required')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('modal-submit-btn'));
    expect(await screen.findByText('Select an API spec or browse for one')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('mock-server-spec-select'), {
      target: { value: '/tmp/pet.yaml' }
    });
    await waitFor(() => {
      expect(screen.queryByText('Select an API spec or browse for one')).not.toBeInTheDocument();
    });
  });
});

describe('CreateMockServerModal API spec validation', () => {
  const submitSpecServer = () => {
    renderModal();
    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: 'Spec Server' } });
    fireEvent.click(screen.getByTestId('mock-server-source-spec'));
    fireEvent.change(screen.getByTestId('mock-server-spec-select'), { target: { value: '/tmp/pet.yaml' } });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));
  };

  const mockSpecValidation = (unwrap) => {
    loadMockResponsesFromSpec.mockReturnValue({ type: 'validate-spec' });
    useDispatch.mockReturnValue(jest.fn((action) => (
      action?.type === 'validate-spec' ? { unwrap } : Promise.resolve(action)
    )));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    createMockServerInstance.mockImplementation((values) => ({ uid: 'ms-1', ...values }));
  });

  it('does not create the mock server when the API spec is invalid', async () => {
    mockSpecValidation(() => Promise.reject(new Error('API spec does not define any paths.')));

    submitSpecServer();

    expect(await screen.findByText('API spec does not define any paths.')).toBeInTheDocument();
    expect(saveMockServerInstance).not.toHaveBeenCalled();
  });

  it('creates the mock server when the API spec is valid', async () => {
    mockSpecValidation(() => Promise.resolve({ responses: [] }));

    submitSpecServer();

    await waitFor(() => expect(saveMockServerInstance).toHaveBeenCalled());
    expect(loadMockResponsesFromSpec).toHaveBeenCalledWith(expect.objectContaining({ specPath: '/tmp/pet.yaml' }));
  });

  it('refuses to save settings when the linked spec no longer has paths', async () => {
    mockSpecValidation(() => Promise.reject(new Error('API spec does not define any paths.')));

    renderModal({ editingInstance: specServer });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));

    expect(await screen.findByText('API spec does not define any paths.')).toBeInTheDocument();
    expect(saveMockServerInstance).not.toHaveBeenCalled();
    expect(loadMockResponsesFromSpec).toHaveBeenCalledWith(expect.objectContaining({
      mockServerUid: 'ms-1',
      specPath: '/tmp/pet.yaml'
    }));
  });

  it('shows a fallback spec error when validation fails without a message', async () => {
    mockSpecValidation(() => Promise.reject(new Error('')));

    submitSpecServer();

    expect(await screen.findByText('The selected API spec is not valid')).toBeInTheDocument();
    expect(saveMockServerInstance).not.toHaveBeenCalled();
  });
});

describe('CreateMockServerModal opened from an API spec', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useDispatch.mockReturnValue(jest.fn(() => Promise.resolve()));
  });

  it('starts on the spec source with that spec selected', () => {
    renderModal({ defaultSourceType: 'spec', defaultApiSpecUid: 'spec-1' });

    expect(screen.getByTestId('mock-server-source-spec')).toBeChecked();
    expect(screen.getByTestId('mock-server-spec-select')).toHaveValue('/tmp/pet.yaml');
  });

  it('leaves the spec unselected when the dropdown does not list it, so Create asks for one', async () => {
    renderModal({ defaultSourceType: 'spec', defaultApiSpecUid: 'spec-missing' });

    expect(screen.getByTestId('mock-server-source-spec')).toBeChecked();
    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: 'Spec Server' } });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));

    expect(await screen.findByText('Select an API spec or browse for one')).toBeInTheDocument();
  });
});

describe('CreateMockServerModal browsing for an API spec', () => {
  const mockBrowseResult = (pathname) => {
    loadMockResponsesFromSpec.mockReturnValue({ type: 'validate-spec' });
    useDispatch.mockReturnValue(jest.fn((action) => {
      if (action?.type === 'browse-spec') return Promise.resolve(pathname);
      if (action?.type === 'validate-spec') return { unwrap: () => Promise.resolve({ responses: [] }) };
      return Promise.resolve(action);
    }));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    createMockServerInstance.mockImplementation((values) => ({ uid: 'ms-1', ...values }));
  });

  it('keeps the API spec source available in a workspace without specs, offering to browse', () => {
    mockBrowseResult(null);
    renderModal({}, emptyWorkspaceState);

    expect(screen.getByTestId('mock-server-source-manual')).toBeChecked();
    expect(screen.getByTestId('mock-server-source-spec')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('mock-server-source-spec'));
    expect(screen.queryByTestId('mock-server-spec-select')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-server-spec-browse-btn')).toHaveTextContent('Choose an API spec file…');
  });

  it('selects a browsed spec by its filename and creates the mock server from it', async () => {
    mockBrowseResult('/tmp/specs/orders.yaml');
    renderModal({}, emptyWorkspaceState);

    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: 'Orders' } });
    fireEvent.click(screen.getByTestId('mock-server-source-spec'));
    fireEvent.click(screen.getByTestId('mock-server-spec-browse-btn'));

    const select = await screen.findByTestId('mock-server-spec-select');
    expect(browseMockServerSpec).toHaveBeenCalled();
    expect(select).toHaveValue('/tmp/specs/orders.yaml');
    expect(select.selectedOptions[0]).toHaveTextContent('orders.yaml');

    fireEvent.click(screen.getByTestId('modal-submit-btn'));

    await waitFor(() => expect(saveMockServerInstance).toHaveBeenCalled());
    expect(loadMockResponsesFromSpec).toHaveBeenCalledWith(expect.objectContaining({ specPath: '/tmp/specs/orders.yaml' }));
  });

  it('switches to a browsed spec from beside the workspace spec list and clears the required error', async () => {
    mockBrowseResult('/tmp/specs/orders.yaml');
    renderModal({ defaultSourceType: 'spec' });

    fireEvent.change(screen.getByTestId('mock-server-name-input'), { target: { value: 'Orders' } });
    fireEvent.click(screen.getByTestId('modal-submit-btn'));
    expect(await screen.findByText('Select an API spec or browse for one')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-server-spec-browse-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('mock-server-spec-select')).toHaveValue('/tmp/specs/orders.yaml');
    });
    expect(screen.queryByText('Select an API spec or browse for one')).not.toBeInTheDocument();
  });

  it('keeps the current selection when the file dialog is cancelled', async () => {
    mockBrowseResult(null);
    renderModal({ defaultSourceType: 'spec', defaultApiSpecUid: 'spec-1' });

    fireEvent.click(screen.getByTestId('mock-server-spec-browse-btn'));

    await waitFor(() => expect(browseMockServerSpec).toHaveBeenCalled());
    expect(screen.getByTestId('mock-server-spec-select')).toHaveValue('/tmp/pet.yaml');
  });
});

describe('CreateMockServerModal empty collection note', () => {
  const stateWithCollection = (overrides) => ({
    ...storeState,
    collections: { collections: [{ ...collection, ...overrides }] }
  });

  const requestWithExamples = {
    uid: 'req-1',
    type: 'http-request',
    name: 'List orders',
    examples: [{ uid: 'ex-1', name: '200 OK' }]
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useDispatch.mockReturnValue(jest.fn(() => Promise.resolve()));
  });

  it('warns next to the sync checkbox that a collection whose requests have no examples will start empty', () => {
    renderModal({ defaultCollectionUid: 'col-1' }, stateWithCollection({
      items: [{ ...requestWithExamples, examples: [] }]
    }));

    expect(screen.getByTestId('mock-server-no-examples-note')).toHaveTextContent(
      'This collection has no saved examples yet, so the mock server will start empty.'
    );
    expect(screen.getByTestId('modal-submit-btn')).not.toBeDisabled();
  });

  it('warns the same way for a collection with no requests yet', () => {
    renderModal({ defaultCollectionUid: 'col-1' }, stateWithCollection({ items: [] }));

    expect(screen.getByTestId('mock-server-no-examples-note')).toBeInTheDocument();
  });

  it('finds examples in nested folders and shows no note', () => {
    renderModal({ defaultCollectionUid: 'col-1' }, stateWithCollection({
      items: [{ uid: 'folder-1', type: 'folder', name: 'Orders', items: [requestWithExamples] }]
    }));

    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();
  });

  it('waits for the collection to finish loading before judging it empty', () => {
    renderModal({ defaultCollectionUid: 'col-1' }, stateWithCollection({ items: [], mountStatus: 'mounting' }));

    expect(screen.getByTestId('mock-server-collection-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();
  });

  it('waits for request files still loading in a mounted collection, then shows the note once they finish', () => {
    const loadingState = stateWithCollection({ items: [{ ...requestWithExamples, examples: [], loading: true }] });
    const { rerender } = renderModal({ defaultCollectionUid: 'col-1' }, loadingState);

    expect(screen.getByTestId('mock-server-collection-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();
    expect(screen.getByTestId('modal-submit-btn')).toBeDisabled();
    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toBeEmptyDOMElement();

    const loadedState = stateWithCollection({ items: [{ ...requestWithExamples, examples: [], loading: false }] });
    useSelector.mockImplementation((selector) => selector(loadedState));
    rerender(
      <ThemeProvider>
        <CreateMockServerModal onClose={jest.fn()} defaultCollectionUid="col-1" />
      </ThemeProvider>
    );

    expect(screen.queryByTestId('mock-server-collection-loading')).not.toBeInTheDocument();
    expect(screen.getByTestId('modal-submit-btn')).not.toBeDisabled();
    expect(screen.getByRole('status')).toBe(statusRegion);
    expect(statusRegion).toHaveTextContent('This collection has no saved examples yet, so the mock server will start empty.');
  });

  it('shows no note before a collection is chosen or for an API spec source', () => {
    renderModal({}, stateWithCollection({ items: [] }));
    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-server-source-spec'));
    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();
  });

  it('shows no note in mock server settings', () => {
    const collectionServer = {
      uid: 'ms-2',
      workspaceUid: 'ws-1',
      name: 'Shop',
      sourceType: 'collection',
      collectionUid: 'col-1',
      port: 4001,
      globalDelay: 0
    };

    renderModal({ editingInstance: collectionServer }, stateWithCollection({ items: [] }));

    expect(screen.queryByTestId('mock-server-no-examples-note')).not.toBeInTheDocument();
  });
});
