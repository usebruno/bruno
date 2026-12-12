import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import reducer, { addTab, focusTab, closeTabs, restoreTabs } from 'providers/ReduxStore/slices/tabs';
import useRecentTabNavigation from './index';

const Harness = ({ enabled }) => {
  useRecentTabNavigation(enabled);
  return <input aria-label="Editor" />;
};

const setup = (enabled = true) => {
  const store = configureStore({ reducer: { tabs: reducer } });
  for (const uid of ['a', 'b', 'c']) {
    store.dispatch(addTab({ uid, collectionUid: 'collection', preview: false }));
  }
  const view = render(<Provider store={store}><Harness enabled={enabled} /></Provider>);
  const pressTab = (reverse = false, extra = {}) => fireEvent.keyDown(view.getByLabelText('Editor'), {
    key: 'Tab', ctrlKey: true, shiftKey: reverse, ...extra
  });
  const release = () => fireEvent.keyUp(window, { key: 'Control' });
  return { store, view, pressTab, release, state: () => store.getState().tabs };
};

describe('recent tab keyboard navigation', () => {
  it('cycles through a stable order while Ctrl is held and commits on release', () => {
    const { pressTab, release, state } = setup();
    expect(pressTab()).toBe(false);
    expect(state().activeTabUid).toBe('b');
    pressTab();
    expect(state().activeTabUid).toBe('a');
    expect(state().recentlyUsedTabUids).toEqual(['c', 'b', 'a']);
    release();
    expect(state().recentlyUsedTabUids).toEqual(['a', 'c', 'b']);
    pressTab();
    expect(state().activeTabUid).toBe('c');
  });

  it('wraps in both directions and accepts a direction change mid-cycle', () => {
    const { pressTab, state } = setup();
    pressTab(true);
    expect(state().activeTabUid).toBe('a');
    pressTab();
    expect(state().activeTabUid).toBe('c');
    pressTab();
    pressTab();
    pressTab();
    expect(state().activeTabUid).toBe('c');
  });

  it('leaves normal Tab and other modifier combinations alone', () => {
    const { pressTab, state } = setup();
    expect(pressTab(false, { ctrlKey: false })).toBe(true);
    expect(pressTab(false, { altKey: true })).toBe(true);
    expect(pressTab(false, { metaKey: true })).toBe(true);
    expect(state().activeTabUid).toBe('c');
  });

  it('does not intercept Ctrl+Tab when disabled', () => {
    const { pressTab, state } = setup(false);
    expect(pressTab()).toBe(true);
    expect(state().activeTabUid).toBe('c');
  });

  it('lets the keybinding editor record and validate Ctrl+Tab', () => {
    const { view, pressTab, state } = setup();
    view.getByLabelText('Editor').classList.add('shortcut-input--editing');
    expect(pressTab()).toBe(true);
    expect(state().activeTabUid).toBe('c');
  });

  it('commits the current selection when the window loses focus', () => {
    const { pressTab, state } = setup();
    pressTab();
    fireEvent.blur(window);
    expect(state().recentTabCycle).toBeNull();
    expect(state().recentlyUsedTabUids).toEqual(['b', 'c', 'a']);
  });

  it('commits and removes handlers when disabled mid-cycle', () => {
    const { store, view, pressTab, state } = setup();
    pressTab();
    view.rerender(<Provider store={store}><Harness enabled={false} /></Provider>);
    expect(state().recentTabCycle).toBeNull();
    expect(state().recentlyUsedTabUids[0]).toBe('b');
    expect(pressTab()).toBe(true);
  });

  it('limits cycling to the active collection', () => {
    const { store, pressTab, state } = setup();
    act(() => {
      store.dispatch(addTab({ uid: 'other', collectionUid: 'other-collection', preview: false }));
      store.dispatch(focusTab({ uid: 'c' }));
    });
    pressTab();
    expect(state().activeTabUid).toBe('b');
    pressTab();
    expect(state().activeTabUid).toBe('a');
    pressTab();
    expect(state().activeTabUid).toBe('c');
  });

  it('starts a fresh cycle after a tab closes mid-cycle', () => {
    const { store, pressTab, state } = setup();
    pressTab();
    act(() => store.dispatch(closeTabs({ tabUids: ['b'] })));
    expect(state().recentTabCycle).toBeNull();
    pressTab();
    expect(state().activeTabUid).toBe('a');
  });

  it('handles zero or one remaining tab', () => {
    const { store, pressTab, state } = setup();
    act(() => store.dispatch(closeTabs({ tabUids: ['a', 'b'] })));
    pressTab();
    expect(state().activeTabUid).toBe('c');
    expect(state().recentTabCycle).toBeNull();
    act(() => store.dispatch(closeTabs({ tabUids: ['c'] })));
    pressTab();
    expect(state().activeTabUid).toBeNull();
  });

  it('includes restored tabs that have not yet been visited', () => {
    const { store, pressTab, state } = setup();
    act(() => {
      store.dispatch(restoreTabs({
        collection: { uid: 'collection', pathname: '/demo', items: [] },
        tabs: [
          { type: 'collection-settings', accessor: 'type', permanent: true },
          { type: 'environment-settings', accessor: 'type', permanent: true }
        ],
        activeTab: null
      }));
    });
    const initialActiveUid = state().activeTabUid;
    const otherTab = state().tabs.find((tab) => tab.uid !== initialActiveUid);
    pressTab();
    expect(state().activeTabUid).toBe(otherTab.uid);
  });
});
