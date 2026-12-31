import { buildTestState } from 'test-utils/buildTestState';
import {
  getTabUidForItem,
  isTabForItemActive,
  selectTabs,
  selectActiveTabUid,
  selectTabByUid,
  selectActiveTab,
  selectTabBarView,
  selectVisibleTabs,
  selectTabsOfAllBars,
  selectTabOwnerName
} from './tab';

describe('tab selectors', () => {
  const baseState = {
    tabs: {
      activeTabUid: null,
      tabs: []
    }
  };

  it('does not resolve request tab uid from response-example pathname fallback', () => {
    const state = {
      ...baseState,
      tabs: {
        ...baseState.tabs,
        tabs: [
          {
            uid: 'example-1',
            type: 'response-example',
            pathname: '/c/req.bru',
            collectionUid: 'c1'
          }
        ]
      }
    };

    const selector = getTabUidForItem({ itemUid: 'request-1', itemPathname: '/c/req.bru', collectionUid: 'c1' });
    expect(selector(state)).toBeNull();
  });

  it('does not mark a request active while an API spec tab is the active one', () => {
    const state = {
      ...baseState,
      tabs: {
        activeTabUid: 'api-spec::scratch::/workspace/petstore.yaml',
        tabs: [
          {
            uid: 'api-spec::scratch::/workspace/petstore.yaml',
            type: 'api-spec',
            apiSpecPathname: '/workspace/petstore.yaml',
            pathname: null,
            collectionUid: 'c1'
          }
        ]
      }
    };

    const selector = isTabForItemActive({ itemUid: 'request-1', itemPathname: '/c/req.bru', collectionUid: 'c1' });
    expect(selector(state)).toBe(false);
  });

  it('does not mark request active when only response-example tab is active on same pathname', () => {
    const state = {
      ...baseState,
      tabs: {
        activeTabUid: 'example-1',
        tabs: [
          {
            uid: 'example-1',
            type: 'response-example',
            pathname: '/c/req.bru',
            collectionUid: 'c1'
          }
        ]
      }
    };

    const selector = isTabForItemActive({ itemUid: 'request-1', itemPathname: '/c/req.bru', collectionUid: 'c1' });
    expect(selector(state)).toBe(false);
  });

  it('does not resolve a tab when only a response-example tab exists for same pathname', () => {
    const state = {
      ...baseState,
      tabs: {
        ...baseState.tabs,
        tabs: [
          {
            uid: 'example-1',
            type: 'response-example',
            pathname: '/c/req.bru',
            collectionUid: 'c1'
          }
        ]
      }
    };

    const selector = getTabUidForItem({ itemUid: 'request-1', itemPathname: '/c/req.bru', collectionUid: 'c1' });
    expect(selector(state)).toBeNull();
  });

  it('still resolves regular request tab by pathname fallback', () => {
    const state = {
      ...baseState,
      tabs: {
        ...baseState.tabs,
        tabs: [
          {
            uid: 'request-1',
            type: 'http-request',
            pathname: '/c/req.bru',
            collectionUid: 'c1'
          }
        ]
      }
    };

    const selector = getTabUidForItem({ itemUid: 'missing-uid', itemPathname: '/c/req.bru', collectionUid: 'c1' });
    expect(selector(state)).toBe('request-1');
  });
});

const tab = (uid, collectionUid, extra = {}) => ({ uid, collectionUid, type: 'request', ...extra });

const buildState = () =>
  buildTestState({
    tabs: {
      tabs: [tab('t1', 'col-a'), tab('t2', 'col-b'), tab('t3', 'col-a')],
      activeTabUid: 't2'
    }
  });

describe('tab field selectors', () => {
  it('selectTabs and selectActiveTabUid are plain field reads', () => {
    const state = buildState();
    expect(selectTabs(state)).toBe(state.tabs.tabs);
    expect(selectActiveTabUid(state)).toBe('t2');
  });

  it('selectTabByUid returns the stored reference, or undefined', () => {
    const state = buildState();
    expect(selectTabByUid(state, 't3')).toBe(state.tabs.tabs[2]);
    expect(selectTabByUid(state, 'missing')).toBeUndefined();
    expect(selectTabByUid(state, null)).toBeUndefined();
  });

  it('selectActiveTab resolves activeTabUid', () => {
    const state = buildState();
    expect(selectActiveTab(state)).toBe(state.tabs.tabs[1]);
    expect(selectActiveTab(buildTestState())).toBeUndefined();
  });

  describe('selectTabBarView', () => {
    it('defaults to All tabs', () => {
      expect(selectTabBarView(buildState())).toBe('allTabs');
    });
  });

  describe('selectVisibleTabs', () => {
    it('shows every tab in All tabs', () => {
      const state = buildState();
      expect(selectVisibleTabs(state)).toBe(state.tabs.tabs);
    });

    it('shows only the active tab\'s collection in By collection', () => {
      const state = buildState();
      const byCollection = { ...state, tabs: { ...state.tabs, tabBarView: 'byCollection' } };
      expect(selectVisibleTabs(byCollection).map((t) => t.uid)).toEqual(['t2']);
    });

    it('keeps the same list until its inputs change', () => {
      const state = { ...buildState(), tabs: { ...buildState().tabs, tabBarView: 'byCollection' } };
      const first = selectVisibleTabs(state);
      const unrelated = { ...state, app: { ...state.app, isDragging: true } };
      expect(selectVisibleTabs(unrelated)).toBe(first);
    });
  });

  describe('selectTabsOfAllBars', () => {
    it('joins the bar on screen with the bars of other workspaces', () => {
      const state = buildState();
      const withOtherBars = {
        ...state,
        tabs: { ...state.tabs, tabBarsOfOtherWorkspaces: { 'ws-2': { tabs: [tab('t9', 'col-c')] } } }
      };
      expect(selectTabsOfAllBars(withOtherBars).map((t) => t.uid)).toEqual(['t1', 't2', 't3', 't9']);
    });
  });

  describe('selectTabOwnerName', () => {
    it('names workspace tabs after the workspace and others after their collection', () => {
      const state = {
        workspaces: { workspaces: [{ uid: 'ws-1', name: 'My Workspace', scratchCollectionUid: 'scratch-1' }] },
        collections: { collections: [{ uid: 'col-a', name: 'Orders API' }] }
      };
      expect(selectTabOwnerName(state, 'scratch-1')).toBe('My Workspace');
      expect(selectTabOwnerName(state, 'col-a')).toBe('Orders API');
      expect(selectTabOwnerName(state, 'missing')).toBe('');
    });

    it('falls back to Untitled Workspace for an unnamed workspace', () => {
      const state = {
        workspaces: { workspaces: [{ uid: 'ws-1', name: '', scratchCollectionUid: 'scratch-1' }] },
        collections: { collections: [] }
      };
      expect(selectTabOwnerName(state, 'scratch-1')).toBe('Untitled Workspace');
    });
  });
});
