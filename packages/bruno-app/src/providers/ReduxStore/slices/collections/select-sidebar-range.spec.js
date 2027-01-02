const { describe, it, expect } = require('@jest/globals');
const { configureStore } = require('@reduxjs/toolkit');

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

jest.mock('react-hot-toast', () => ({
  success: jest.fn(),
  error: jest.fn()
}));

const collectionsReducer = require('providers/ReduxStore/slices/collections').default;
const { selectSidebarRange } = require('providers/ReduxStore/slices/collections/actions');

const request = (uid, seq) => ({ uid, name: uid, seq, type: 'http-request', pathname: `/col-a/${uid}.bru`, request: { url: '' } });

const buildStore = (lastClickedSidebarUid) => {
  const workspaces = { workspaces: [{ uid: 'ws', type: 'default', collections: [{ path: '/col-a' }] }], activeWorkspaceUid: 'ws' };
  return configureStore({
    reducer: {
      collections: collectionsReducer,
      workspaces: (state = workspaces) => state
    },
    preloadedState: {
      collections: {
        collectionSortOrder: 'default',
        selectedSidebarUids: [],
        lastClickedSidebarUid,
        collections: [{
          uid: 'col-a',
          name: 'col-a',
          pathname: '/col-a',
          collapsed: false,
          items: [request('r1', 1), request('r2', 2), request('r3', 3), request('r4', 4)]
        }]
      },
      workspaces
    }
  });
};

const selection = (store) => store.getState().collections.selectedSidebarUids;

describe('selectSidebarRange', () => {
  it('selects the range in the store order when no rendered rows are given', () => {
    const store = buildStore('r1');

    store.dispatch(selectSidebarRange({ uid: 'r3', searchText: '' }));

    expect(selection(store)).toEqual(['r1', 'r2', 'r3']);
  });

  it('selects the range in the rendered order, including rows the store does not hold', () => {
    const store = buildStore('r4');

    store.dispatch(selectSidebarRange({ uid: 'index-row', searchText: 'hit', renderedUids: ['col-a', 'r4', 'r2', 'index-row', 'r1'] }));

    expect(selection(store)).toEqual(['r4', 'r2', 'index-row']);
  });

  it('selects upwards from the anchor in the rendered order', () => {
    const store = buildStore('index-row');

    store.dispatch(selectSidebarRange({ uid: 'col-a', searchText: 'hit', renderedUids: ['col-a', 'r4', 'index-row', 'r1'] }));

    expect(selection(store)).toEqual(['col-a', 'r4', 'index-row']);
  });

  it('selects only the clicked row when the anchor is not rendered', () => {
    const store = buildStore('r3');

    store.dispatch(selectSidebarRange({ uid: 'r2', searchText: 'hit', renderedUids: ['col-a', 'r2', 'r4'] }));

    expect(selection(store)).toEqual(['r2']);
  });

  it('leaves the selection alone when the clicked row is not rendered', () => {
    const store = buildStore('r1');

    store.dispatch(selectSidebarRange({ uid: 'r3', searchText: 'hit', renderedUids: ['col-a', 'r1', 'r2'] }));

    expect(selection(store)).toEqual([]);
  });
});
