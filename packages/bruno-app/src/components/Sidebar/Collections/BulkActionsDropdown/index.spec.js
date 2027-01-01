import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import { runWithMountedCollections } from 'providers/ReduxStore/slices/collections/actions';
import MenuDropdown from 'ui/MenuDropdown';
import BulkActionsDropdown from './index';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  mountCollection: jest.fn(),
  dropPendingMountAction: jest.fn(),
  runWithMountedCollections: jest.fn((collectionUids, action, mountOptions) => ({ type: 'test/runWithMountedCollections', collectionUids, action, mountOptions }))
}));

const mockSidebarMenuContainerRef = { current: null };

jest.mock('components/Sidebar/SidebarAccordionContext', () => ({
  useSidebarAccordion: () => ({ dropdownContainerRef: mockSidebarMenuContainerRef })
}));

jest.mock('ui/MenuDropdown', () => jest.fn(({ items, opened }) => {
  if (!opened) return null;
  return (
    <div>
      {items.map((item) => (
        <button key={item.id} data-testid={`menu-${item.id}`} onClick={item.onClick}>
          {item.label}
        </button>
      ))}
    </div>
  );
}));

describe('BulkActionsDropdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows Delete option for an app-only selection', () => {
    useSelector.mockImplementation((selector) => {
      const state = {
        collections: {
          selectedSidebarUids: ['app1'],
          collections: [
            {
              uid: 'c1',
              pathname: '/c1',
              items: [
                { uid: 'app1', type: 'app', pathname: '/c1/app1' }
              ]
            }
          ]
        },
        workspaces: {
          workspaces: []
        }
      };
      return selector(state);
    });

    render(<BulkActionsDropdown visible={true} />);

    expect(screen.getByTestId('menu-delete')).toBeInTheDocument();
  });

  it('stops the sidebar scrolling while the menu is open', () => {
    useSelector.mockImplementation((selector) => selector({
      collections: { selectedSidebarUids: ['c1'], collections: [{ uid: 'c1', pathname: '/c1', items: [] }] },
      workspaces: { workspaces: [] }
    }));

    render(<BulkActionsDropdown visible={true} />);

    const menuProps = MenuDropdown.mock.lastCall[0];
    expect(menuProps.scrollLockRef).toBe(mockSidebarMenuContainerRef);
  });
});

describe('BulkActionsDropdown in search', () => {
  const folder = { uid: 'f1', type: 'folder', name: 'grp', pathname: '/c1/grp', collapsed: false, items: [] };
  const request = { uid: 'r1', type: 'http-request', name: 'hit', pathname: '/c1/hit.bru', examples: [], request: {} };
  const otherRequest = { uid: 'r2', type: 'http-request', name: 'hit-2', pathname: '/c2/hit-2.bru', examples: [], request: {} };
  const searchResultCollections = [
    { uid: 'c1', pathname: '/c1', collapsed: false, mountStatus: 'unmounted', items: [folder, request] },
    { uid: 'c2', pathname: '/c2', collapsed: false, mountStatus: 'unmounted', items: [otherRequest] }
  ];
  let dispatch;

  const mockState = (selectedSidebarUids) => {
    useSelector.mockImplementation((selector) => selector({
      collections: { selectedSidebarUids, collections: [] },
      workspaces: { workspaces: [] }
    }));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    dispatch = jest.fn();
    useDispatch.mockReturnValue(dispatch);
  });

  it('labels Collapse from the search collapse state, not the stored one', () => {
    mockState(['f1']);
    const { rerender } = render(
      <BulkActionsDropdown visible={true} onClose={jest.fn()} searchResultCollections={searchResultCollections} isSearchEntryCollapsed={() => true} setSearchEntriesCollapsed={jest.fn()} />
    );
    expect(screen.getByTestId('menu-collapse')).toHaveTextContent('Expand Selected');

    rerender(
      <BulkActionsDropdown visible={true} onClose={jest.fn()} searchResultCollections={searchResultCollections} isSearchEntryCollapsed={() => false} setSearchEntriesCollapsed={jest.fn()} />
    );
    expect(screen.getByTestId('menu-collapse')).toHaveTextContent('Collapse Selected');
  });

  it('collapses through the search collapse state and leaves the stored collapse state alone', () => {
    mockState(['c1', 'c2']);
    const setSearchEntriesCollapsed = jest.fn();
    const onClose = jest.fn();
    render(
      <BulkActionsDropdown visible={true} onClose={onClose} searchResultCollections={searchResultCollections} isSearchEntryCollapsed={() => false} setSearchEntriesCollapsed={setSearchEntriesCollapsed} onRequestRemoveCollections={jest.fn()} />
    );

    fireEvent.click(screen.getByTestId('menu-collapse'));

    expect(setSearchEntriesCollapsed).toHaveBeenCalledTimes(1);
    const [entries, isCollapsed] = setSearchEntriesCollapsed.mock.calls[0];
    expect(entries.map((entry) => entry.uid)).toEqual(['c1', 'c2']);
    expect(isCollapsed).toBe(true);
    expect(dispatch.mock.calls.map(([action]) => action.type)).toEqual(['collections/clearSidebarSelection']);
    expect(onClose).toHaveBeenCalled();
  });

  it('mounts every selected collection once before deleting, and deletes the items found in the mounted collections', () => {
    mockState(['r1', 'r2']);
    const onRequestDeleteItems = jest.fn();
    const onClose = jest.fn();
    render(
      <BulkActionsDropdown visible={true} onClose={onClose} searchResultCollections={searchResultCollections} isSearchEntryCollapsed={() => false} setSearchEntriesCollapsed={jest.fn()} onRequestDeleteItems={onRequestDeleteItems} />
    );

    fireEvent.click(screen.getByTestId('menu-delete'));

    expect(onRequestDeleteItems).not.toHaveBeenCalled();
    expect(runWithMountedCollections).toHaveBeenCalledTimes(1);
    const [collectionUids, action, mountOptions] = runWithMountedCollections.mock.calls[0];
    expect(collectionUids).toEqual(['c1', 'c2']);
    expect(mountOptions).toEqual({ skipTabRestore: true });

    const mountedRequest = { ...request, name: 'hit (mounted)' };
    action([
      { uid: 'c1', pathname: '/c1', items: [folder, mountedRequest] },
      { uid: 'c2', pathname: '/c2', items: [otherRequest] }
    ]);

    const [selection] = onRequestDeleteItems.mock.calls[0];
    expect(selection.map((entry) => entry.uid)).toEqual(['r1', 'r2']);
    expect(selection[0].item).toBe(mountedRequest);
    expect(onClose).toHaveBeenCalled();
  });

  it('deletes at once, without mounting, outside search', () => {
    useSelector.mockImplementation((selector) => selector({
      collections: { selectedSidebarUids: ['r1'], collections: [{ uid: 'c1', pathname: '/c1', items: [request] }] },
      workspaces: { workspaces: [] }
    }));
    const onRequestDeleteItems = jest.fn();
    render(<BulkActionsDropdown visible={true} onClose={jest.fn()} onRequestDeleteItems={onRequestDeleteItems} />);

    fireEvent.click(screen.getByTestId('menu-delete'));

    expect(runWithMountedCollections).not.toHaveBeenCalled();
    expect(onRequestDeleteItems.mock.calls[0][0].map((entry) => entry.uid)).toEqual(['r1']);
  });
});
