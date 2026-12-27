jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('utils/mock-server/is-enabled', () => ({
  isMockServerEnabled: jest.fn(() => true)
}));

import { configureStore } from '@reduxjs/toolkit';
import tabsReducer from 'providers/ReduxStore/slices/tabs';
import { isMockServerEnabled } from 'utils/mock-server/is-enabled';
import { browseMockServerSpec, restoreCollectionTabs } from './actions';

const COLLECTION_UID = 'col-1';

const buildStore = (preferences = {}) => configureStore({
  reducer: {
    tabs: tabsReducer,
    app: (state = { preferences }) => state
  }
});

describe('restoreCollectionTabs', () => {
  const collection = { uid: COLLECTION_UID, pathname: '/collections/demo', format: 'yml' };
  const snapshotTabs = [
    { type: 'variables', accessor: 'type', permanent: true },
    { type: 'mock-server', mockServerUid: 'mock-server-1', name: 'Dog API', permanent: true },
    { type: 'mock-server-dashboard', mockServerUid: 'mock-server-2', permanent: true },
    { type: 'mock-response', mockServerUid: 'mock-server-1', responseUid: 'mock-response-1', name: 'Get dog', permanent: true }
  ];

  const restoredTypes = (store) => store.getState().tabs.tabs.map((tab) => tab.type);

  afterEach(() => {
    isMockServerEnabled.mockReturnValue(true);
  });

  it('restores saved mock tabs', () => {
    const store = buildStore();

    store.dispatch(restoreCollectionTabs({ collection, tabs: snapshotTabs, activeTab: null }));

    expect(restoredTypes(store)).toEqual(['variables', 'mock-server', 'mock-server', 'mock-response']);
  });

  it('drops mock tabs when mock server is off', () => {
    isMockServerEnabled.mockReturnValue(false);
    const store = buildStore();

    store.dispatch(restoreCollectionTabs({ collection, tabs: snapshotTabs, activeTab: null }));

    expect(restoredTypes(store)).toEqual(['variables']);
  });
});

describe('browseMockServerSpec', () => {
  const browse = () => browseMockServerSpec()(jest.fn(), jest.fn());

  it('resolves to the picked spec path, or null when the dialog is cancelled', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ success: true, specPath: '/specs/orders.yaml' }) };
    await expect(browse()).resolves.toBe('/specs/orders.yaml');
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:mock-server-browse-spec');

    window.ipcRenderer.invoke.mockResolvedValue({ success: true, specPath: null });
    await expect(browse()).resolves.toBeNull();
  });

  it('surfaces a rejected file as an error', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ success: false, error: 'Invalid file format.' }) };
    await expect(browse()).rejects.toThrow('Invalid file format.');
  });
});
