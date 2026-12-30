import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import appReducer from 'providers/ReduxStore/slices/app';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import { OPEN_COLLECTION_PAGES } from '..';
import Sidebar from './index';

jest.mock('nanoid', () => {
  let count = 0;
  return { customAlphabet: () => () => `mock-id-${(count += 1)}` };
});

const renderMenu = (activePageId = OPEN_COLLECTION_PAGE.CHOOSE_FOLDER, modal = {}) => {
  const store = configureStore({
    reducer: { openCollectionModal: openCollectionModalReducer, app: appReducer },
    preloadedState: {
      openCollectionModal: { ...openCollectionModalReducer(undefined, { type: 'init' }), isOpen: true, page: activePageId, ...modal }
    }
  });
  render(
    <Provider store={store}>
      <ThemeProvider>
        <Sidebar titleId="menu-title" pages={OPEN_COLLECTION_PAGES} activePageId={activePageId} />
      </ThemeProvider>
    </Provider>
  );
  return store;
};

const menuItems = () => within(screen.getByTestId('open-collection-menu')).getAllByRole('button');

describe('Sidebar', () => {
  it('lists every page in registry order', () => {
    renderMenu();

    expect(menuItems().map((item) => item.querySelector('.menu-item-label').textContent)).toEqual(OPEN_COLLECTION_PAGES.map((page) => page.label));
  });

  it('lists Recents first, then Choose folder and Import, each without a shortcut', () => {
    renderMenu();

    expect(menuItems().slice(0, 3).map((item) => item.textContent)).toEqual(['Recents', 'Choose folder', 'Import file or URL']);
  });

  it('shows Choose folder without opening the folder picker when its item is clicked', () => {
    const store = renderMenu(OPEN_COLLECTION_PAGE.RECENTS);

    fireEvent.click(screen.getByTestId('open-collection-menu-item-choose-folder'));

    expect(store.getState().openCollectionModal.page).toBe(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER);
    expect(store.getState().openCollectionModal.chooseFolder.status).toBe('idle');
  });

  it('lists the source pages under Sources', () => {
    renderMenu();

    const sources = screen.getByRole('group', { name: 'Sources' });
    const sourceLabels = OPEN_COLLECTION_PAGES.filter((page) => page.group === 'sources').map((page) => page.label);
    expect(sourceLabels).toEqual(['My computer', 'Git']);
    expect(within(sources).getAllByRole('button').map((item) => item.textContent)).toEqual(sourceLabels);
  });

  it('lists Git under Sources after My computer', () => {
    renderMenu();

    const sources = screen.getByRole('group', { name: 'Sources' });
    const labels = within(sources).getAllByRole('button').map((item) => item.textContent);
    expect(labels.indexOf('Git')).toBe(labels.indexOf('My computer') + 1);
  });

  it('marks only the active page', () => {
    renderMenu(OPEN_COLLECTION_PAGE.RECENTS);

    const current = menuItems().filter((item) => item.getAttribute('aria-current') === 'page');
    expect(current).toEqual([screen.getByTestId('open-collection-menu-item-recents')]);
  });

  it('switches the page when an item is clicked', () => {
    const store = renderMenu();

    fireEvent.click(screen.getByTestId('open-collection-menu-item-my-computer'));

    expect(store.getState().openCollectionModal.page).toBe(OPEN_COLLECTION_PAGE.MY_COMPUTER);
  });

  it('moves focus with the arrow keys and wraps at both ends', () => {
    renderMenu();
    const items = menuItems();
    items[0].focus();

    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();

    fireEvent.keyDown(items[1], { key: 'ArrowUp' });
    fireEvent.keyDown(items[0], { key: 'ArrowUp' });
    expect(items[items.length - 1]).toHaveFocus();

    fireEvent.keyDown(items[items.length - 1], { key: 'ArrowDown' });
    expect(items[0]).toHaveFocus();
  });

  it('shows a spinner on Git and keeps every page reachable while a clone runs', () => {
    const store = renderMenu('git', { pageBusy: true });

    const gitItem = screen.getByTestId('open-collection-menu-item-git');
    expect(gitItem).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('open-collection-menu-item-git-spinner')).toBeInTheDocument();
    menuItems().forEach((item) => expect(item).not.toHaveAttribute('aria-disabled'));
    menuItems().filter((item) => item !== gitItem).forEach((item) => {
      expect(item).not.toHaveAttribute('aria-busy');
      expect(item.querySelector('.animate-spin')).toBeNull();
    });

    fireEvent.click(screen.getByTestId('open-collection-menu-item-recents'));
    expect(store.getState().openCollectionModal.page).toBe('recents');
    expect(screen.getByTestId('open-collection-menu-item-git-spinner')).toBeInTheDocument();
  });

  it('shows no spinner when no clone runs', () => {
    renderMenu('git');

    expect(screen.getByTestId('open-collection-menu-item-git')).not.toHaveAttribute('aria-busy');
    expect(screen.queryByTestId('open-collection-menu-item-git-spinner')).toBeNull();
  });
});
