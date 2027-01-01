import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import MockResponseSidebarItem from './index';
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

jest.mock('components/Sidebar/SidebarAccordionContext', () => ({
  useSidebarAccordion: () => ({ dropdownContainerRef: { current: null } })
}));

jest.mock('ui/MenuDropdown', () => ({ children }) => <div>{children}</div>);

jest.mock('providers/ReduxStore/slices/tabs', () => ({
  addTab: jest.fn((payload) => ({ type: 'add-tab', payload })),
  closeTabs: jest.fn(),
  updateTabMeta: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/workspaces/actions', () => ({
  mountScratchCollection: jest.fn((uid) => ({ type: 'mount-scratch', uid }))
}));

jest.mock('providers/ReduxStore/slices/mock-server/index', () => ({
  deleteMockResponse: jest.fn(),
  saveMockResponse: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/collections', () => ({
  removeMockResponseEditor: jest.fn(),
  syncMockResponseEditorSaved: jest.fn()
}));

const response = { uid: 'resp-1', name: 'List pets' };
const instance = { uid: 'ms-1', collectionUid: 'col-1' };

const stateWithScratch = (scratchCollectionUid) => ({
  tabs: { activeTabUid: null },
  mockServer: { mockResponses: {} },
  workspaces: {
    activeWorkspaceUid: 'ws-1',
    workspaces: [{ uid: 'ws-1', scratchCollectionUid }]
  }
});

describe('MockResponseSidebarItem', () => {
  let state;

  const dispatch = (action) => (
    typeof action === 'function' ? action(dispatch, () => state) : action
  );

  beforeEach(() => {
    jest.clearAllMocks();
    useDispatch.mockReturnValue(jest.fn(dispatch));
  });

  const renderItem = (scratchCollectionUid, item = response) => {
    state = stateWithScratch(scratchCollectionUid);
    useSelector.mockImplementation((selector) => selector(state));
    return render(
      <ThemeProvider theme={themes.light}>
        <MockResponseSidebarItem
          response={item}
          instance={instance}
          collectionUid="col-1"
          location={{ mockServerUid: 'ms-1' }}
        />
      </ThemeProvider>
    );
  };

  it('opens the response in the workspace scratch collection', async () => {
    renderItem('scratch-1');

    fireEvent.click(screen.getByRole('button', { name: 'List pets' }));

    await waitFor(() => expect(addTab).toHaveBeenCalledWith(expect.objectContaining({
      uid: 'resp-1',
      type: 'mock-response',
      collectionUid: 'scratch-1',
      mockServerUid: 'ms-1'
    })));
    expect(mountScratchCollection).not.toHaveBeenCalled();
  });

  it('mounts the scratch collection before opening the response when the workspace has none', async () => {
    mountScratchCollection.mockImplementation(() => () => Promise.resolve({ uid: 'scratch-2' }));
    renderItem(undefined);

    fireEvent.click(screen.getByRole('button', { name: 'List pets' }));

    await waitFor(() => expect(addTab).toHaveBeenCalledWith(expect.objectContaining({
      collectionUid: 'scratch-2'
    })));
    expect(mountScratchCollection).toHaveBeenCalledWith('ws-1');
  });

  it('does not open the response when mounting the scratch collection fails', async () => {
    mountScratchCollection.mockImplementation(() => () => Promise.resolve(undefined));
    renderItem(undefined);

    fireEvent.click(screen.getByRole('button', { name: 'List pets' }));

    await waitFor(() => expect(mountScratchCollection).toHaveBeenCalled());
    expect(addTab).not.toHaveBeenCalled();
  });

  it('does not open a route this version cannot model', async () => {
    const graphqlRoute = { uid: 'raw-1', name: 'Cart query', raw: { info: { name: 'Cart query', type: 'graphql' } } };
    renderItem('scratch-1', graphqlRoute);

    const button = screen.getByRole('button', { name: 'Cart query' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'graphql route · not supported in this version');

    fireEvent.click(button);
    expect(addTab).not.toHaveBeenCalled();
  });
});
