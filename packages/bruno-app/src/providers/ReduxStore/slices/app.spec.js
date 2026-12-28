import { configureStore } from '@reduxjs/toolkit';
import appReducer, {
  toggleVariablesSidebar,
  closeVariablesSidebar,
  showVariablesSidebar,
  showAiSidebar,
  navigateRecentlyUsedTab
} from './app';
import chatReducer, { openAiSidebar, popOutAiChat } from './chat';
import tabsReducer, { addTab } from './tabs';

const createStore = () => configureStore({
  reducer: { app: appReducer, chat: chatReducer }
});

describe('recent tab navigation from special pages', () => {
  it.each([0, 1])('preserves special pages with %s eligible tabs', (count) => {
    const store = configureStore({ reducer: { app: appReducer, tabs: tabsReducer } });
    if (count) store.dispatch(addTab({ uid: 'a', collectionUid: 'collection', preview: false }));
    for (const flag of ['showHomePage', 'showManageWorkspacePage']) {
      store.dispatch({ type: `app/${flag}` });
      store.dispatch(navigateRecentlyUsedTab());
      expect(store.getState().app[flag]).toBe(true);
      expect(store.getState().tabs.recentTabCycle).toBeNull();
    }
  });

  it.each(['showHomePage', 'showManageWorkspacePage'])('shows the selected tab from %s without resetting the cycle', (flag) => {
    const initialApp = appReducer(undefined, { type: 'init' });
    const store = configureStore({
      reducer: { app: appReducer, tabs: tabsReducer },
      preloadedState: { app: initialApp }
    });
    for (const uid of ['a', 'b', 'c']) {
      store.dispatch(addTab({ uid, collectionUid: 'collection', preview: false }));
    }
    store.dispatch({ type: `app/${flag}` });
    expect(store.getState().app[flag]).toBe(true);
    store.dispatch(navigateRecentlyUsedTab());
    expect(store.getState().app.showHomePage).toBe(false);
    expect(store.getState().app.showManageWorkspacePage).toBe(false);
    expect(store.getState().tabs.activeTabUid).toBe('b');
    store.dispatch(navigateRecentlyUsedTab());
    expect(store.getState().tabs.activeTabUid).toBe('a');
  });
});

describe('variables sidebar', () => {
  it('opens and closes with toggleVariablesSidebar', () => {
    const store = createStore();

    store.dispatch(toggleVariablesSidebar());
    expect(store.getState().app.isVariablesSidebarOpen).toBe(true);

    store.dispatch(toggleVariablesSidebar());
    expect(store.getState().app.isVariablesSidebarOpen).toBe(false);
  });

  it('closes the docked AI sidebar when it opens', () => {
    const store = createStore();
    store.dispatch(openAiSidebar());

    store.dispatch(showVariablesSidebar());

    expect(store.getState().app.isVariablesSidebarOpen).toBe(true);
    expect(store.getState().chat.isOpen).toBe(false);
  });

  it('keeps a popped-out AI chat open when it opens', () => {
    const store = createStore();
    store.dispatch(openAiSidebar());
    store.dispatch(popOutAiChat());

    store.dispatch(showVariablesSidebar());

    expect(store.getState().app.isVariablesSidebarOpen).toBe(true);
    expect(store.getState().chat.isOpen).toBe(true);
    expect(store.getState().chat.isPoppedOut).toBe(true);
  });

  it('closes when the AI sidebar is shown docked', () => {
    const store = createStore();
    store.dispatch(showVariablesSidebar());

    store.dispatch(showAiSidebar());

    expect(store.getState().chat.isOpen).toBe(true);
    expect(store.getState().app.isVariablesSidebarOpen).toBe(false);
  });

  it('docks a popped-out AI chat when it is shown from the sidebar switch', () => {
    const store = createStore();
    store.dispatch(openAiSidebar());
    store.dispatch(popOutAiChat());

    store.dispatch(showAiSidebar());

    expect(store.getState().chat.isOpen).toBe(true);
    expect(store.getState().chat.isPoppedOut).toBe(false);
  });

  it('closes when a popped-out AI chat is docked', () => {
    const store = createStore();
    store.dispatch(openAiSidebar());
    store.dispatch(popOutAiChat());
    store.dispatch(showVariablesSidebar());

    store.dispatch(showAiSidebar());

    expect(store.getState().chat.isPoppedOut).toBe(false);
    expect(store.getState().app.isVariablesSidebarOpen).toBe(false);
  });

  it('closes with closeVariablesSidebar', () => {
    const store = createStore();
    store.dispatch(toggleVariablesSidebar());

    store.dispatch(closeVariablesSidebar());

    expect(store.getState().app.isVariablesSidebarOpen).toBe(false);
  });
});
