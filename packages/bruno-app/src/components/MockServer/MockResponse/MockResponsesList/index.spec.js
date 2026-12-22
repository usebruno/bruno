import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import { ThemeProvider } from 'styled-components';
import toast from 'react-hot-toast';
import themes from 'themes/index';
import MockResponsesList from './index';
import {
  loadMockResponsesFromSpec,
  syncMockResponsesFromExamples
} from 'providers/ReduxStore/slices/mock-server/index';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { mountScratchCollection } from 'providers/ReduxStore/slices/workspaces/actions';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn()
}));

jest.mock('react-hot-toast', () => ({
  error: jest.fn(),
  success: jest.fn()
}));

jest.mock('components/Portal', () => ({ children }) => <div>{children}</div>);

jest.mock('components/Modal', () => ({ children, handleConfirm, confirmText }) => (
  <div>
    {children}
    <button type="button" onClick={handleConfirm}>{confirmText}</button>
  </div>
));

jest.mock('providers/ReduxStore/slices/mock-server/index', () => ({
  createMockResponse: jest.fn(),
  deleteMockResponse: jest.fn(),
  loadMockResponses: jest.fn(() => ({ type: 'load-responses' })),
  loadMockResponsesFromSpec: jest.fn(),
  saveMockResponse: jest.fn(),
  syncMockResponsesFromExamples: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/tabs', () => ({
  addTab: jest.fn(),
  closeTabs: jest.fn(),
  updateTabMeta: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/collections', () => ({
  removeMockResponseEditor: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/workspaces/actions', () => ({
  mountScratchCollection: jest.fn(() => ({ type: 'mount-scratch' }))
}));

const NO_PATHS = 'API spec does not define any paths.';

const instance = {
  uid: 'ms-1',
  workspaceUid: 'ws-1',
  name: 'Pets',
  sourceType: 'spec',
  specPath: '/tmp/pet.yaml',
  port: 4000
};

const existingResponse = {
  uid: 'resp-1',
  name: 'List pets',
  request: { method: 'GET', url: '/pets' },
  rules: { conditions: [] }
};

const storeState = {
  collections: { collections: [] },
  workspaces: {
    activeWorkspaceUid: 'ws-1',
    workspaces: [{ uid: 'ws-1', pathname: '/tmp/ws' }]
  },
  apiSpec: {
    apiSpecs: [{ uid: 'spec-1', name: 'pet', pathname: '/tmp/pet.yaml' }]
  },
  mockServer: {
    mockResponses: { 'ms-1': [existingResponse] },
    servers: {}
  }
};

const rejection = (message) => ({
  unwrap: () => Promise.reject(new Error(message))
});

describe('MockResponsesList spec actions', () => {
  let dispatch;

  beforeEach(() => {
    jest.clearAllMocks();
    storeState.workspaces.activeWorkspaceUid = 'ws-1';
    storeState.workspaces.workspaces[0] = { uid: 'ws-1', pathname: '/tmp/ws', scratchCollectionUid: 'scratch-1' };
    dispatch = jest.fn((action) => {
      if (typeof action === 'function') {
        return action(dispatch, () => storeState);
      }
      if (action?.type === 'load-from-spec') {
        return rejection(NO_PATHS);
      }
      if (action?.type === 'mount-scratch') {
        return Promise.resolve({ uid: 'scratch-mounted' });
      }
      return { unwrap: () => Promise.resolve({}) };
    });
    useDispatch.mockReturnValue(dispatch);
    useSelector.mockImplementation((selector) => selector(storeState));
    loadMockResponsesFromSpec.mockReturnValue({ type: 'load-from-spec' });
    syncMockResponsesFromExamples.mockReturnValue({ type: 'save-responses' });
  });

  const renderList = () => render(
    <ThemeProvider theme={themes.light}>
      <MockResponsesList instance={instance} />
    </ThemeProvider>
  );

  it('shows a route this version cannot model as read-only, with no editor or mock URL', () => {
    const graphqlRoute = { uid: 'raw-1', name: 'Cart query', raw: { info: { name: 'Cart query', type: 'graphql' } } };
    storeState.mockServer.mockResponses['ms-1'] = [existingResponse, graphqlRoute];

    try {
      renderList();

      expect(screen.getByTestId('mock-response-unsupported-raw-1')).toHaveTextContent('graphql route · not supported in this version');
      expect(screen.queryByTestId('mock-response-open-raw-1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-response-copy-raw-1')).not.toBeInTheDocument();
      expect(screen.getByTestId('mock-response-delete-raw-1')).toBeInTheDocument();
      expect(screen.getByTestId('mock-response-open-resp-1')).toBeInTheDocument();
    } finally {
      storeState.mockServer.mockResponses['ms-1'] = [existingResponse];
    }
  });

  it('keeps existing responses when syncing a spec that has no paths', async () => {
    renderList();

    fireEvent.click(screen.getByTestId('mock-response-sync-spec-btn'));
    fireEvent.click(screen.getByRole('button', { name: 'Sync' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(NO_PATHS));
    expect(syncMockResponsesFromExamples).not.toHaveBeenCalled();
    expect(screen.getByText('List pets')).toBeInTheDocument();
  });

  it('syncs from the spec linked to this mock server and names a missing file', async () => {
    const missingFile = 'File does not exist at "/tmp/pet.yaml". Please check the selected file and retry.';
    dispatch.mockImplementation((action) => (
      action?.type === 'load-from-spec' ? rejection(missingFile) : { unwrap: () => Promise.resolve({ responses: [] }) }
    ));
    renderList();

    fireEvent.click(screen.getByTestId('mock-response-sync-spec-btn'));
    fireEvent.click(screen.getByRole('button', { name: 'Sync' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(missingFile));
    expect(loadMockResponsesFromSpec).toHaveBeenCalledWith(expect.objectContaining({
      mockServerUid: 'ms-1',
      workspacePath: '/tmp/ws',
      specPath: '/tmp/pet.yaml'
    }));
  });

  const openResponse = () => {
    renderList();
    fireEvent.click(screen.getByTestId('mock-response-open-resp-1'));
  };

  it('opens a mock response in the workspace scratch collection', async () => {
    storeState.workspaces.workspaces[0].scratchCollectionUid = 'scratch-1';

    openResponse();

    await waitFor(() => expect(addTab).toHaveBeenCalledWith(expect.objectContaining({
      uid: 'resp-1',
      type: 'mock-response',
      collectionUid: 'scratch-1',
      mockServerUid: 'ms-1'
    })));
    expect(mountScratchCollection).not.toHaveBeenCalled();
  });

  it('mounts the scratch collection before opening a mock response', async () => {
    delete storeState.workspaces.workspaces[0].scratchCollectionUid;

    openResponse();

    await waitFor(() => expect(addTab).toHaveBeenCalledWith(expect.objectContaining({
      collectionUid: 'scratch-mounted',
      type: 'mock-response'
    })));
    expect(mountScratchCollection).toHaveBeenCalledWith('ws-1');
  });

  it('does not open a mock response when no workspace is active', async () => {
    storeState.workspaces.activeWorkspaceUid = 'missing';

    openResponse();

    await waitFor(() => expect(screen.getByText('List pets')).toBeInTheDocument());
    expect(addTab).not.toHaveBeenCalled();
  });
});
