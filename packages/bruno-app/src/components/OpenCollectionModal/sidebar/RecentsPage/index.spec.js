import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { VirtuosoMockContext } from 'react-virtuoso';
import { ThemeProvider } from 'providers/Theme';
import { callIpc } from 'utils/common/ipc';
import { browseDirectories, openMultipleCollections } from 'providers/ReduxStore/slices/collections/actions';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import appReducer from 'providers/ReduxStore/slices/app';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import { openCollectionModal, recentCollectionsChangedEvent } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import RecentsPage from './index';

jest.mock('nanoid', () => {
  let count = 0;
  return { customAlphabet: () => () => `mock-id-${(count += 1)}` };
});
jest.mock('react-hot-toast', () => {
  const mockToast = jest.fn();
  mockToast.success = jest.fn();
  mockToast.error = jest.fn();
  return { __esModule: true, default: mockToast };
});
jest.mock('utils/common/ipc', () => ({ callIpc: jest.fn() }));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectories: jest.fn(),
  mountCollection: jest.fn(),
  openMultipleCollections: jest.fn()
}));

const LIST_RECENT_COLLECTIONS = 'renderer:recent-collections:remove-deleted-and-list';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const billing = { path: '/Users/me/work/billing', name: 'Billing', openedAt: Date.now() - 5 * MINUTE, removedAt: null };
const openOne = { path: '/Users/me/work/open', name: 'Open One', openedAt: Date.now() - 3 * DAY, removedAt: Date.now() - 2 * HOUR };
const orders = { path: '/Users/me/shop/orders', name: 'Orders', openedAt: Date.now() - 3 * DAY, removedAt: Date.now() - 5 * DAY };
const recentCollections = [billing, openOne, orders];

const openedInRedux = (uid, pathname, name) => ({ uid, pathname, name, mountStatus: 'mounted', collapsed: false });
const openCollectionInRedux = openedInRedux('collection-1', '/Users/me/work/open', 'Open One');
const restoredCollectionInRedux = openedInRedux('collection-2', '/Users/me/work/restored', 'Restored');

const recentsReturn = (result) =>
  callIpc.mockImplementation((channel) => (channel === LIST_RECENT_COLLECTIONS ? result : Promise.resolve()));

const renderPage = ({ open = [openCollectionInRedux] } = {}) => {
  const dispatchedActions = [];
  const workspace = { uid: 'workspace-1', collections: open.map((collection) => ({ path: collection.pathname })) };
  const store = configureStore({
    reducer: {
      openCollectionModal: openCollectionModalReducer,
      app: appReducer,
      collections: (state = { collections: open }) => state,
      workspaces: (state = { workspaces: [workspace], activeWorkspaceUid: 'workspace-1' }) => state
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(() => (next) => (action) => {
        dispatchedActions.push(action);
        return next(action);
      })
  });
  store.dispatch(openCollectionModal(OPEN_COLLECTION_PAGE.RECENTS));
  render(
    <Provider store={store}>
      <ThemeProvider>
        <VirtuosoMockContext.Provider value={{ viewportHeight: 1000, itemHeight: 49 }}>
          <RecentsPage />
        </VirtuosoMockContext.Provider>
      </ThemeProvider>
    </Provider>
  );
  return { store, dispatchedActions };
};

const modalState = (store) => store.getState().openCollectionModal;
const findRows = () => screen.findAllByTestId('recents-row');
const rowNames = () => screen.queryAllByTestId('recents-row').map((row) => within(row).getByTestId('recents-row-name').textContent);
const rowFor = (name) => screen.queryAllByTestId('recents-row').find((row) => within(row).getByTestId('recents-row-name').textContent === name);
const checkboxFor = (name) => within(rowFor(name)).getByLabelText(`Select ${name}`);

describe('RecentsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    recentsReturn(Promise.resolve(recentCollections));
    browseDirectories.mockReturnValue(() => Promise.resolve([]));
    openMultipleCollections.mockReturnValue(() => new Promise(() => {}));
  });

  it('shows that it is loading until the recent collections arrive', () => {
    recentsReturn(new Promise(() => {}));
    renderPage();

    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(callIpc).toHaveBeenCalledWith(LIST_RECENT_COLLECTIONS);
  });

  it('lists every recent collection newest first, showing the ones already open like the others with an Open button', async () => {
    renderPage();
    await findRows();

    expect(rowNames()).toEqual(['Billing', 'Open One', 'Orders']);
    expect(within(rowFor('Open One')).getByTestId('recents-row-open')).toHaveTextContent('Open');
    expect(within(rowFor('Open One')).getByLabelText('Select Open One')).toBeInTheDocument();
  });

  it('shows the later of when each collection was opened or removed, without saying which', async () => {
    renderPage();
    await findRows();

    expect(within(rowFor('Billing')).getByTestId('recents-row-meta')).toHaveTextContent(/^5m ago$/);
    expect(within(rowFor('Open One')).getByTestId('recents-row-meta')).toHaveTextContent(/^2h ago$/);
    expect(within(rowFor('Orders')).getByTestId('recents-row-meta')).toHaveTextContent(/^3d ago$/);
  });

  it('leaves out the open collections Recents has no record of', async () => {
    renderPage({ open: [openCollectionInRedux, restoredCollectionInRedux] });
    await findRows();

    expect(rowNames()).toEqual(['Billing', 'Open One', 'Orders']);
  });

  it('lists a collection removed from another workspace but open in this one in its recorded place, with the time it was removed and an Open button', async () => {
    const removedInOtherWorkspace = { path: '/Users/me/work/restored', name: 'Restored', openedAt: Date.now() - DAY, removedAt: Date.now() - MINUTE };
    recentsReturn(Promise.resolve([removedInOtherWorkspace, ...recentCollections]));
    renderPage({ open: [openCollectionInRedux, restoredCollectionInRedux] });
    await findRows();

    expect(rowNames()).toEqual(['Restored', 'Billing', 'Open One', 'Orders']);
    expect(within(rowFor('Restored')).getByTestId('recents-row-meta')).toHaveTextContent(/^1m ago$/);
    expect(within(rowFor('Restored')).getByTestId('recents-row-open')).toHaveTextContent('Open');
  });

  it('puts focus in the search box once the list appears', async () => {
    renderPage();
    await findRows();

    expect(screen.getByTestId('recents-search')).toHaveFocus();
  });

  it('opens the ticked collections and has them recorded in Recents', async () => {
    renderPage();
    await findRows();

    fireEvent.click(rowFor('Billing'));
    fireEvent.click(rowFor('Orders'));
    const openSelected = screen.getByTestId('recents-open-selected');
    expect(openSelected).toHaveTextContent('Open 2 collections');

    fireEvent.click(openSelected);
    expect(openMultipleCollections).toHaveBeenCalledWith(['/Users/me/work/billing', '/Users/me/shop/orders'], { silent: true, dontSendDisplayErrors: true, recordRecent: true });
  });

  it('opens the focused collection with Enter', async () => {
    renderPage();
    await findRows();

    checkboxFor('Orders').focus();
    fireEvent.keyDown(checkboxFor('Orders'), { key: 'Enter' });

    expect(openMultipleCollections).toHaveBeenCalledWith(['/Users/me/shop/orders'], { silent: true, dontSendDisplayErrors: true, recordRecent: true });
  });

  it('shows the settings of a collection that is already open from its Open button instead of opening it again', async () => {
    const { store, dispatchedActions } = renderPage();
    await findRows();

    fireEvent.click(within(rowFor('Open One')).getByRole('button', { name: 'Open Open One' }));

    expect(openMultipleCollections).not.toHaveBeenCalled();
    await waitFor(() => expect(dispatchedActions).toContainEqual(addTab({ uid: 'collection-1', collectionUid: 'collection-1', type: 'collection-settings' })));
    expect(modalState(store).isOpen).toBe(false);
  });

  it('shows an empty Recents when it has no record yet, even with collections open in the workspace', async () => {
    recentsReturn(Promise.resolve([]));
    renderPage({ open: [openCollectionInRedux, restoredCollectionInRedux] });

    expect(await screen.findByTestId('recents-empty')).toBeInTheDocument();
    expect(rowNames()).toEqual([]);
  });

  it('finds a collection by its path and offers Choose folder when nothing matches', async () => {
    const { store } = renderPage();
    await findRows();
    const search = (text) => fireEvent.change(screen.getByTestId('recents-search'), { target: { value: text } });

    expect(screen.queryByTestId('recents-choose-folder')).not.toBeInTheDocument();

    search('shop');
    expect(rowNames()).toEqual(['Orders']);

    search('  payroll ');
    const noMatch = screen.getByTestId('recents-no-match');
    expect(noMatch).toHaveTextContent('No collection matches “payroll”');
    expect(noMatch).toHaveTextContent('Recents only lists collections you have opened before. If it lives somewhere else, choose its folder.');

    await act(async () => {
      fireEvent.click(screen.getByTestId('recents-no-match-choose-folder'));
    });
    expect(modalState(store).page).toBe(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER);
    expect(browseDirectories).toHaveBeenCalledTimes(1);
  });

  it('shows an empty Recents with a way to browse for a collection folder', async () => {
    recentsReturn(Promise.resolve([]));
    const { store } = renderPage({ open: [] });

    const emptyState = await screen.findByTestId('recents-empty');
    expect(emptyState).toHaveTextContent('No Recent collections here..');
    expect(emptyState).toHaveTextContent('Start with a sample collection');
    expect(within(emptyState).getAllByRole('button').map((button) => button.textContent)).toEqual(['Choose folder']);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    });
    expect(modalState(store).page).toBe(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER);
    expect(browseDirectories).toHaveBeenCalledTimes(1);
  });

  it('says why Recents is not available and lists the collections after trying again', async () => {
    recentsReturn(Promise.reject(new Error('Error invoking remote method \'renderer:recent-collections:remove-deleted-and-list\': Error: disk failure')));
    renderPage({ open: [] });

    const failure = await screen.findByTestId('recents-error');
    expect(failure).toHaveTextContent('Recents isn’t available');
    expect(failure).toHaveTextContent('disk failure');
    expect(within(failure).getByRole('button', { name: 'Open a collection folder…' })).toBeInTheDocument();

    recentsReturn(Promise.resolve(recentCollections));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await findRows();
    expect(rowNames()).toEqual(['Billing', 'Open One', 'Orders']);
  });

  it('says why Recents is not available even with collections open in the workspace', async () => {
    recentsReturn(Promise.reject(new Error('disk failure')));
    renderPage();

    expect(await screen.findByTestId('recents-error')).toHaveTextContent('disk failure');
    expect(rowNames()).toEqual([]);
  });

  it('keeps the list and the ticked collections when a later refresh fails', async () => {
    const { store } = renderPage();
    await findRows();
    fireEvent.click(rowFor('Billing'));

    recentsReturn(Promise.reject(new Error('disk failure')));
    await act(async () => {
      store.dispatch(recentCollectionsChangedEvent());
    });

    expect(screen.queryByTestId('recents-error')).not.toBeInTheDocument();
    expect(rowNames()).toEqual(['Billing', 'Open One', 'Orders']);
    expect(screen.getByTestId('recents-open-selected')).toHaveTextContent('Open 1 collection');
  });

  it('puts focus on Choose folder when trying again finds no collections', async () => {
    recentsReturn(Promise.reject(new Error('disk failure')));
    renderPage({ open: [] });
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    tryAgain.focus();

    recentsReturn(Promise.resolve([]));
    await act(async () => {
      fireEvent.click(tryAgain);
    });

    expect(screen.getByTestId('recents-empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose folder' })).toHaveFocus();
  });

  it('updates the list when the recent collections change and keeps the ticked ones', async () => {
    const { store } = renderPage();
    await findRows();
    fireEvent.click(rowFor('Billing'));

    recentsReturn(Promise.resolve([orders, billing]));
    await act(async () => {
      store.dispatch(recentCollectionsChangedEvent());
    });

    expect(rowNames()).toEqual(['Orders', 'Billing']);
    expect(screen.getByTestId('recents-open-selected')).toHaveTextContent('Open 1 collection');
  });

  it('keeps a collection whose folder is gone until the main process forgets it, then puts focus in the search box', async () => {
    openMultipleCollections.mockReturnValue(() => Promise.resolve({ opened: [], failed: [], invalid: [billing.path] }));
    const { store } = renderPage();
    await findRows();
    checkboxFor('Billing').focus();

    await act(async () => {
      fireEvent.keyDown(checkboxFor('Billing'), { key: 'Enter' });
    });
    expect(modalState(store).isOpen).toBe(true);
    expect(rowNames()).toEqual(['Billing', 'Open One', 'Orders']);

    recentsReturn(Promise.resolve([openOne, orders]));
    await act(async () => {
      store.dispatch(recentCollectionsChangedEvent());
    });

    expect(rowNames()).toEqual(['Open One', 'Orders']);
    expect(screen.getByTestId('recents-search')).toHaveFocus();
  });

  it('puts focus on its first action when the last collection goes away', async () => {
    recentsReturn(Promise.resolve([billing]));
    const { store } = renderPage({ open: [] });
    await findRows();
    checkboxFor('Billing').focus();

    recentsReturn(Promise.resolve([]));
    await act(async () => {
      store.dispatch(recentCollectionsChangedEvent());
    });

    expect(screen.getByRole('button', { name: 'Choose folder' })).toHaveFocus();
  });
});
