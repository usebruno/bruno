jest.mock('nanoid', () => {
  let counter = 0;
  return {
    customAlphabet: () => () => {
      counter += 1;
      return `uid-${counter}`;
    }
  };
});

import { hydrateSnapshotLookups } from 'utils/snapshot';
import { buildSavedTabBar, buildSavedTabsOfCollection } from './restore';

const WORKSPACE = { uid: 'ws-1', pathname: '/ws', apiSpecs: [] };
const SCRATCH_UID = 'scratch-1';
const ORDERS = { uid: 'orders', pathname: '/cols/orders', format: 'bru', items: [] };
const USERS = { uid: 'users', pathname: '/cols/users', format: 'yml', items: [] };

const requestTab = (pathname, extra = {}) => ({ type: 'http-request', accessor: 'pathname', pathname, permanent: true, ...extra });

const buildLookups = ({ tabBar, collections = [], workspaceExtra = {} }) => hydrateSnapshotLookups({
  workspaces: [{ pathname: '/ws', collections: collections.map((entry) => entry.pathname), ...(tabBar ? { tabBar } : {}), ...workspaceExtra }],
  collections: collections.map((entry) => ({ workspacePathname: '/ws', environment: { collection: '', global: '' }, ...entry }))
});

const restore = (lookups, collections = [ORDERS, USERS]) => buildSavedTabBar({
  workspace: WORKSPACE,
  scratchCollectionUid: SCRATCH_UID,
  collections,
  snapshotLookups: lookups
});

const pathnames = (bar) => bar.tabs.map((tab) => tab.pathname || tab.type);

describe('buildSavedTabBar', () => {
  it('orders the tabs of the last save by their position in the bar, across collections', () => {
    const lookups = buildLookups({
      tabBar: { lastSaveNumber: 7, activeTabPosition: 1 },
      collections: [
        { pathname: '/cols/orders', tabsSaveNumber: 7, tabs: [requestTab('/cols/orders/a.bru', { barPosition: 0 }), requestTab('/cols/orders/b.bru', { barPosition: 2 })] },
        { pathname: '/cols/users', tabsSaveNumber: 7, tabs: [requestTab('/cols/users/c.yml', { barPosition: 1 })] }
      ]
    });

    expect(pathnames(restore(lookups))).toEqual(['/cols/orders/a.bru', '/cols/users/c.yml', '/cols/orders/b.bru']);
  });

  it('puts the tabs of an older save after the last save, as one block per collection', () => {
    const lookups = buildLookups({
      tabBar: { lastSaveNumber: 7 },
      collections: [
        { pathname: '/cols/orders', tabsSaveNumber: 3, tabs: [requestTab('/cols/orders/a.bru', { barPosition: 0 }), requestTab('/cols/orders/b.bru', { barPosition: 5 })] },
        { pathname: '/cols/users', tabsSaveNumber: 7, tabs: [requestTab('/cols/users/c.yml', { barPosition: 4 })] }
      ]
    });

    expect(pathnames(restore(lookups))).toEqual(['/cols/users/c.yml', '/cols/orders/a.bru', '/cols/orders/b.bru']);
  });

  it('keeps today\'s order for a snapshot saved before tab positions existed', () => {
    const lookups = buildLookups({
      collections: [
        { pathname: '/cols/orders', tabs: [requestTab('/cols/orders/a.bru')] },
        { pathname: '/cols/users', tabs: [requestTab('/cols/users/c.yml')] }
      ],
      workspaceExtra: { workspaceTabs: ['workspaceEnvironments'] }
    });

    expect(pathnames(restore(lookups))).toEqual(['/cols/orders/a.bru', '/cols/users/c.yml', 'workspaceEnvironments']);
  });

  it('skips request paths of the other file format', () => {
    const lookups = buildLookups({
      collections: [
        { pathname: '/cols/orders', tabs: [requestTab('/cols/orders/ping.yml'), { type: 'collection-settings', accessor: 'type', permanent: true }] },
        { pathname: '/cols/users', tabs: [requestTab('/cols/users/ping.bru'), { type: 'collection-runner', accessor: 'type', permanent: true }] }
      ]
    });

    expect(restore(lookups).tabs.map((tab) => tab.type)).toEqual(['collection-settings', 'collection-runner']);
  });

  it('restores one tab per mock server', () => {
    const lookups = buildLookups({
      collections: [{
        pathname: '/cols/orders',
        tabs: [
          { type: 'mock-server', accessor: 'type::mockServerUid', mockServerUid: 'mock-1', name: 'Dog API', permanent: true },
          { type: 'mock-server', accessor: 'type::mockServerUid', mockServerUid: 'mock-1', name: 'Dog API copy', permanent: true }
        ],
        activeTab: { accessor: 'type::mockServerUid', value: 'mock-1' }
      }],
      workspaceExtra: { lastActiveCollectionPathname: '/cols/orders' }
    });

    const bar = restore(lookups, [ORDERS]);

    expect(bar.tabs).toHaveLength(1);
    expect(bar.activeTabUid).toBe('mock-1');
  });

  it('focuses the saved active tab of the last active collection', () => {
    const lookups = buildLookups({
      collections: [{ pathname: '/cols/orders', tabs: [requestTab('/cols/orders/a.bru'), requestTab('/cols/orders/b.bru')], activeTab: { accessor: 'pathname', value: '/cols/orders/b.bru' } }],
      workspaceExtra: { lastActiveCollectionPathname: '/cols/orders' }
    });

    const bar = restore(lookups, [ORDERS]);

    expect(bar.activeTabUid).toBe('/cols/orders/b.bru');
    expect(bar.fallbackActiveTabUid).toBeNull();
  });

  it('focuses the restored tab nearest the saved active position when the active tab did not come back', () => {
    const lookups = buildLookups({
      tabBar: { lastSaveNumber: 2, activeTabPosition: 3 },
      collections: [{ pathname: '/cols/orders', tabsSaveNumber: 2, tabs: [requestTab('/cols/orders/a.bru', { barPosition: 0 }), requestTab('/cols/orders/b.bru', { barPosition: 4 })] }]
    });

    const bar = restore(lookups, [ORDERS]);

    expect(bar.activeTabUid).toBe('/cols/orders/b.bru');
    expect(bar.fallbackActiveTabUid).toBe('/cols/orders/b.bru');
  });

  it('leaves the bar empty when the last save had no tabs', () => {
    const bar = restore(buildLookups({ tabBar: { lastSaveNumber: 1 } }), []);

    expect(bar.tabs).toEqual([]);
    expect(bar.activeTabUid).toBeNull();
  });

  it('opens the workspace overview when nothing was ever saved', () => {
    const bar = restore(buildLookups({}), []);

    expect(bar.tabs.map((tab) => tab.type)).toEqual(['workspaceOverview']);
    expect(bar.activeTabUid).toBe(`${SCRATCH_UID}-overview`);
  });

  it('turns Preferences saved on a collection into the workspace\'s own tab, once', () => {
    const lookups = buildLookups({
      collections: [
        { pathname: '/cols/orders', tabs: [{ type: 'preferences', accessor: 'type', permanent: true }] },
        { pathname: '/cols/users', tabs: [{ type: 'preferences', accessor: 'type', permanent: true }] }
      ]
    });

    const bar = restore(lookups);

    expect(bar.tabs).toEqual([expect.objectContaining({ uid: `${SCRATCH_UID}-preferences`, collectionUid: SCRATCH_UID, type: 'preferences' })]);
  });

  it('keeps only the last preview', () => {
    const lookups = buildLookups({
      collections: [{ pathname: '/cols/orders', tabs: [requestTab('/cols/orders/a.bru', { permanent: false }), requestTab('/cols/orders/b.bru', { permanent: false })] }]
    });

    expect(restore(lookups, [ORDERS]).tabs.map((tab) => tab.preview)).toEqual([false, true]);
  });

  it('restores the saved view and marks every collection as restored', () => {
    const bar = restore(buildLookups({ tabBar: { lastSaveNumber: 1, tabBarView: 'byCollection' } }));

    expect(bar.tabBarView).toBe('byCollection');
    expect(bar.collectionUidsWithRestoredTabs).toEqual(['orders', 'users']);
  });
});

describe('buildSavedTabsOfCollection', () => {
  it('keeps saved positions only from the last save and reports the saved active tab', () => {
    const lookups = buildLookups({
      tabBar: { lastSaveNumber: 5 },
      collections: [{ pathname: '/cols/orders', tabsSaveNumber: 5, tabs: [requestTab('/cols/orders/a.bru', { barPosition: 2 })], activeTab: { accessor: 'pathname', value: '/cols/orders/a.bru' } }]
    });

    const { tabs, savedActiveTabUid } = buildSavedTabsOfCollection({ workspace: WORKSPACE, scratchCollectionUid: SCRATCH_UID, collection: ORDERS, snapshotLookups: lookups });

    expect(tabs[0].savedBarPosition).toBe(2);
    expect(savedActiveTabUid).toBe('/cols/orders/a.bru');
  });

  it('returns nothing for a collection without saved tabs', () => {
    const lookups = buildLookups({});

    expect(buildSavedTabsOfCollection({ workspace: WORKSPACE, scratchCollectionUid: SCRATCH_UID, collection: ORDERS, snapshotLookups: lookups, strictWorkspaceScope: true }))
      .toEqual({ tabs: [], savedActiveTabUid: null });
  });
});
