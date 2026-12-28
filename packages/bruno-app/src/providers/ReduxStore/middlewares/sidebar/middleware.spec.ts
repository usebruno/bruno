import { configureStore } from '@reduxjs/toolkit';
import sidebarReducer, {
  setSidebarWidth,
  toggleSidebarCollapse,
  toggleSidebarSearch
} from 'providers/ReduxStore/slices/sidebar';
import { sidebarMiddleware } from './middleware';

const createStore = () =>
  configureStore({
    reducer: { sidebar: sidebarReducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(sidebarMiddleware.middleware)
  });

describe('sidebar middleware', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores the width', () => {
    const store = createStore();

    store.dispatch(setSidebarWidth(300));

    expect(localStorage.getItem('bruno.leftSidebarWidth')).toBe('300');
  });

  it('stores the new collapsed value', () => {
    const store = createStore();

    store.dispatch(toggleSidebarCollapse());
    expect(localStorage.getItem('bruno.sidebarCollapsed')).toBe('true');

    store.dispatch(toggleSidebarCollapse());
    expect(localStorage.getItem('bruno.sidebarCollapsed')).toBe('false');
  });

  it('does not store search', () => {
    const store = createStore();

    store.dispatch(toggleSidebarSearch());

    expect(localStorage.length).toBe(0);
  });
});
