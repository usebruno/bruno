import { configureStore } from '@reduxjs/toolkit';
import tabsReducer, { addTab, cycleRecentlyUsedTab, finishRecentTabCycle } from '../../slices/tabs';
import { serializeSnapshot } from './serializeSnapshot';

jest.mock('./serializeSnapshot', () => ({ serializeSnapshot: jest.fn() }));

window.ipcRenderer = { invoke: jest.fn().mockResolvedValue(undefined) };
const { snapshotMiddleware } = require('./middleware');

describe('recent tab cycle snapshot saving', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    serializeSnapshot.mockImplementation(async (state) => ({ activeTabUid: state.tabs.activeTabUid }));
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('debounces the completed selection without saving intermediate cycle steps', async () => {
    let tabs = tabsReducer(undefined, { type: 'init' });
    for (const uid of ['a', 'b', 'c']) {
      tabs = tabsReducer(tabs, addTab({ uid, collectionUid: 'collection', preview: false }));
    }
    const store = configureStore({
      reducer: { app: (state = { snapshotReady: true }) => state, tabs: tabsReducer },
      preloadedState: { tabs },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(snapshotMiddleware)
    });
    store.dispatch(cycleRecentlyUsedTab());
    await jest.advanceTimersByTimeAsync(1000);
    expect(serializeSnapshot).not.toHaveBeenCalled();
    store.dispatch(cycleRecentlyUsedTab());
    store.dispatch(finishRecentTabCycle());
    await jest.advanceTimersByTimeAsync(500);
    // Pointerdown or Control release without a cycle must not postpone a pending save.
    store.dispatch(finishRecentTabCycle());
    await jest.advanceTimersByTimeAsync(499);
    expect(serializeSnapshot).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:snapshot:save', { activeTabUid: 'a' });
    expect(serializeSnapshot).toHaveBeenCalledTimes(1);
  });

  it('does not serialize or write on repeated finishes without an active cycle', async () => {
    const store = configureStore({
      reducer: { app: (state = { snapshotReady: true }) => state, tabs: tabsReducer },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(snapshotMiddleware)
    });
    store.dispatch(finishRecentTabCycle());
    store.dispatch(finishRecentTabCycle());
    await jest.advanceTimersByTimeAsync(2000);
    expect(serializeSnapshot).not.toHaveBeenCalled();
    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
  });
});
