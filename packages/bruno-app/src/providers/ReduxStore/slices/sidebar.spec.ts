import { configureStore } from '@reduxjs/toolkit';
import sidebarReducer, {
  setSidebarWidth,
  toggleSidebarCollapse,
  toggleSidebarSearch
} from './sidebar';

const createStore = () => configureStore({ reducer: { sidebar: sidebarReducer } });

describe('sidebar slice', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('initial state', () => {
    it('uses the defaults when nothing is stored', () => {
      expect(createStore().getState().sidebar).toEqual({
        width: 250,
        collapsed: false,
        searchOpen: false
      });
    });

    it('reads the stored values', () => {
      localStorage.setItem('bruno.leftSidebarWidth', '320');
      localStorage.setItem('bruno.sidebarCollapsed', 'true');

      expect(createStore().getState().sidebar).toEqual({
        width: 320,
        collapsed: true,
        searchOpen: false
      });
    });

    it('falls back to the default width for an invalid stored value', () => {
      localStorage.setItem('bruno.leftSidebarWidth', 'wide');

      expect(createStore().getState().sidebar.width).toBe(250);
    });
  });

  it('sets the width', () => {
    const store = createStore();

    store.dispatch(setSidebarWidth(300));

    expect(store.getState().sidebar.width).toBe(300);
  });

  it('toggles collapse', () => {
    const store = createStore();

    store.dispatch(toggleSidebarCollapse());
    expect(store.getState().sidebar.collapsed).toBe(true);

    store.dispatch(toggleSidebarCollapse());
    expect(store.getState().sidebar.collapsed).toBe(false);
  });

  it('toggles search', () => {
    const store = createStore();

    store.dispatch(toggleSidebarSearch());

    expect(store.getState().sidebar.searchOpen).toBe(true);
  });
});
