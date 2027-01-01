jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import Git from './index';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn(), custom: jest.fn() }
}));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectory: jest.fn(),
  cloneGitRepository: jest.fn(),
  fetchBranchesForRepositoryUrl: jest.fn(() => () => Promise.resolve({ branches: [], defaultBranch: '' })),
  findCollectionsInClonedRepository: jest.fn(),
  openMultipleCollections: jest.fn()
}));

jest.mock('./tabs', () => {
  const GitUrlTab = jest.requireActual('./GitUrlTab').default;
  const OtherSource = ({ openTab }) => (
    <div>
      <input aria-label="Other search" />
      <button type="button" onClick={() => openTab('git-url', { url: 'https://gitlab.com/acme/api.git' })}>open acme api</button>
      <button type="button" onClick={() => openTab('git-url', { url: 'https://gitlab.com/acme/web.git' })}>open acme web</button>
      <button type="button" onClick={() => openTab('missing', { url: 'https://gitlab.com/acme/api.git' })}>open missing tab</button>
    </div>
  );
  return {
    GIT_PAGE_TABS: [
      { id: 'other', label: 'Other source', panelTestId: 'open-collection-git-panel-other', component: OtherSource },
      { id: 'git-url', label: 'From Git repo URL', panelTestId: 'open-collection-git-panel', component: GitUrlTab }
    ]
  };
});

const renderTabbedPage = (modal = {}) => {
  const store = configureStore({
    reducer: {
      app: () => ({ gitVersion: '2.40.0', gitOperationProgress: {}, preferences: { general: { defaultLocation: '/home/user/collections' } } }),
      workspaces: () => ({ workspaces: [], activeWorkspaceUid: null }),
      openCollectionModal: openCollectionModalReducer
    },
    preloadedState: {
      openCollectionModal: { ...openCollectionModalReducer(undefined, { type: 'init' }), isOpen: true, page: 'git', ...modal }
    }
  });
  const { unmount } = render(
    <Provider store={store}>
      <ThemeProvider theme={themes.light}>
        <Git />
      </ThemeProvider>
    </Provider>
  );
  return { store, unmount };
};

const tab = (tabId) => screen.getByTestId(`open-collection-git-tab-${tabId}`);
const panelOf = (tabId) => screen.getByTestId(tabId === 'other' ? 'open-collection-git-panel-other' : 'open-collection-git-panel');

describe('Git with more than one tab', () => {
  it('shows the tab bar and opens on the first tab with both tabs loaded and the other one hidden', () => {
    renderTabbedPage();

    expect(screen.getByTestId('open-collection-git-tabs')).toHaveAttribute('role', 'tablist');
    expect(tab('other')).toHaveAttribute('aria-selected', 'true');
    expect(tab('git-url')).toHaveAttribute('aria-selected', 'false');
    expect(panelOf('other')).not.toHaveAttribute('inert');
    expect(panelOf('git-url')).toHaveAttribute('inert');
    expect(panelOf('git-url')).toHaveClass('hidden');
    expect(screen.getByLabelText('Repository URL')).toBeInTheDocument();
  });

  it('puts a 16px gap between the tab bar and every panel', () => {
    renderTabbedPage();

    expect(panelOf('other')).toHaveClass('pt-4', 'git-page-panel');
    expect(panelOf('git-url')).toHaveClass('pt-4', 'git-page-panel');
    expect(getComputedStyle(panelOf('git-url')).getPropertyValue('--git-page-side-padding').trim()).toBe('1.25rem');
  });

  it('links each tab to its panel', () => {
    renderTabbedPage();

    ['other', 'git-url'].forEach((tabId) => {
      const panel = panelOf(tabId);
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(tab(tabId)).toHaveAttribute('aria-controls', panel.id);
      expect(panel).toHaveAttribute('aria-labelledby', tab(tabId).id);
    });
  });

  it('keeps what was typed in a tab after visiting the other one', () => {
    renderTabbedPage();
    fireEvent.change(screen.getByLabelText('Other search'), { target: { value: 'payments' } });

    fireEvent.click(tab('git-url'));
    expect(tab('git-url')).toHaveAttribute('aria-selected', 'true');
    expect(panelOf('other')).toHaveAttribute('inert');
    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: 'https://gitlab.com/acme/api.git' } });
    fireEvent.click(tab('other'));

    expect(screen.getByLabelText('Other search')).toHaveValue('payments');
    fireEvent.click(tab('git-url'));
    expect(screen.getByLabelText('Repository URL')).toHaveValue('https://gitlab.com/acme/api.git');
  });

  it('opens on the last used tab, also when the page is shown again', () => {
    const { unmount, store } = renderTabbedPage({ lastGitTab: 'git-url' });
    expect(tab('git-url')).toHaveAttribute('aria-selected', 'true');
    expect(panelOf('other')).toHaveAttribute('inert');

    fireEvent.click(tab('other'));
    unmount();
    renderTabbedPage(store.getState().openCollectionModal);

    expect(tab('other')).toHaveAttribute('aria-selected', 'true');
    expect(panelOf('git-url')).toHaveAttribute('inert');
  });

  it('remembers the Git repo URL tab when another tab opened it', () => {
    const { store } = renderTabbedPage();
    fireEvent.click(screen.getByText('open acme api'));

    expect(store.getState().openCollectionModal.lastGitTab).toBe('git-url');
  });

  it('opens on the first tab when the last used tab does not exist', () => {
    renderTabbedPage({ lastGitTab: 'missing' });

    expect(tab('other')).toHaveAttribute('aria-selected', 'true');
  });

  it('switches tabs with Enter', () => {
    renderTabbedPage();
    fireEvent.keyDown(tab('git-url'), { key: 'Enter' });

    expect(tab('git-url')).toHaveAttribute('aria-selected', 'true');
  });

  it('moves focus between tabs with the arrow, Home and End keys without switching tabs', () => {
    renderTabbedPage();
    const tabs = screen.getByTestId('open-collection-git-tabs');
    expect(tab('other')).toHaveAttribute('tabindex', '0');
    expect(tab('git-url')).toHaveAttribute('tabindex', '-1');

    tab('other').focus();
    fireEvent.keyDown(tabs, { key: 'ArrowRight' });
    expect(tab('git-url')).toHaveFocus();
    fireEvent.keyDown(tabs, { key: 'ArrowRight' });
    expect(tab('other')).toHaveFocus();
    fireEvent.keyDown(tabs, { key: 'ArrowLeft' });
    expect(tab('git-url')).toHaveFocus();
    fireEvent.keyDown(tabs, { key: 'Home' });
    expect(tab('other')).toHaveFocus();
    fireEvent.keyDown(tabs, { key: 'End' });
    expect(tab('git-url')).toHaveFocus();
    expect(tab('other')).toHaveAttribute('aria-selected', 'true');
  });

  it('opens the Git repo URL tab with the URL filled in from another tab', () => {
    renderTabbedPage();
    fireEvent.click(screen.getByText('open acme api'));

    expect(tab('git-url')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Repository URL')).toHaveValue('https://gitlab.com/acme/api.git');
  });

  it('reloads the form with the new URL each time another tab opens it', () => {
    renderTabbedPage();
    fireEvent.click(screen.getByText('open acme api'));
    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: 'https://gitlab.com/typed/by-hand.git' } });
    fireEvent.click(tab('other'));
    fireEvent.click(screen.getByText('open acme api'));
    expect(screen.getByLabelText('Repository URL')).toHaveValue('https://gitlab.com/acme/api.git');

    fireEvent.click(tab('other'));
    fireEvent.click(screen.getByText('open acme web'));
    expect(screen.getByLabelText('Repository URL')).toHaveValue('https://gitlab.com/acme/web.git');
  });

  it('ignores a request to open a tab that does not exist', () => {
    renderTabbedPage();
    fireEvent.click(screen.getByText('open missing tab'));

    expect(tab('other')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Repository URL')).toHaveValue('');
  });

  describe('while a clone runs', () => {
    it('locks the tabs', () => {
      renderTabbedPage({ pageBusy: true });
      fireEvent.click(tab('git-url'));

      expect(tab('other')).toHaveAttribute('aria-selected', 'true');
      expect(tab('git-url')).toHaveAttribute('aria-disabled', 'true');
    });

    it('ignores a request from another tab to open the Git repo URL tab', () => {
      renderTabbedPage({ pageBusy: true });
      fireEvent.click(screen.getByText('open acme api'));

      expect(tab('other')).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByLabelText('Repository URL')).toHaveValue('');
    });
  });
});
