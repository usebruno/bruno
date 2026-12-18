jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import CloneGitRepository from './index';

const mockListBranches = (url) => window.ipcRenderer.invoke('renderer:list-remote-branches-for-url', { url });

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectory: jest.fn(),
  cloneGitRepository: jest.fn(),
  fetchBranchesForRepositoryUrl: (url) => () => mockListBranches(url),
  findCollectionsInClonedRepository: jest.requireActual('providers/ReduxStore/slices/collections/actions')
    .findCollectionsInClonedRepository,
  openMultipleCollections: jest.fn()
}));

const COLLECTION_SEARCH_CHANNEL = 'renderer:collection-search:find-in-folders';

const API_URL = 'https://github.com/acme/api.git';

const appReducer = (
  state = {
    gitVersion: '2.40.0',
    gitOperationProgress: {},
    preferences: { general: { defaultLocation: '/home/user/collections' } }
  }
) => state;

const createStore = () =>
  configureStore({
    reducer: {
      app: appReducer,
      workspaces: () => ({ workspaces: [], activeWorkspaceUid: null })
    }
  });

const typeUrl = (url) => fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: url } });

const renderFlow = ({ url, ...props } = {}, store = createStore()) => {
  const view = render(
    <Provider store={store}>
      <ThemeProvider theme={themes.light}>
        <CloneGitRepository onClose={jest.fn()} onFinish={jest.fn()} variant="inline" {...props} />
      </ThemeProvider>
    </Provider>
  );
  if (url) {
    typeUrl(url);
  }
  return view;
};

const advance = (ms) => act(async () => {
  jest.advanceTimersByTime(ms);
});

const branchListCalls = () =>
  window.ipcRenderer.invoke.mock.calls.filter(([channel]) => channel === 'renderer:list-remote-branches-for-url');

describe('CloneGitRepository initialUrl', () => {
  beforeAll(() => {
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    window.ipcRenderer = {
      invoke: jest.fn((channel) =>
        channel === COLLECTION_SEARCH_CHANNEL
          ? Promise.resolve({ folders: [], collections: [], brokenCollectionPaths: [], unreadableFolderCount: 0, stoppedEarly: false })
          : Promise.resolve({ branches: ['main', 'dev'], defaultBranch: 'main' }))
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete window.ipcRenderer;
  });

  it('fills an editable URL from initialUrl and lists its branches right away', async () => {
    renderFlow({ initialUrl: API_URL });

    const input = screen.getByLabelText('Repository URL');
    expect(input).toHaveValue(API_URL);
    expect(input).not.toHaveAttribute('readonly');
    expect(input).not.toBeDisabled();

    await advance(0);
    expect(branchListCalls()).toEqual([['renderer:list-remote-branches-for-url', { url: API_URL }]]);

    typeUrl('https://gitlab.com/acme/other.git');
    expect(input).toHaveValue('https://gitlab.com/acme/other.git');
  });

  it('does not list branches on its own for an initialUrl with a token in it', async () => {
    renderFlow({ initialUrl: 'https://user:token@gitlab.com/acme/api.git' });

    expect(screen.getByLabelText('Repository URL')).toHaveValue('https://user:token@gitlab.com/acme/api.git');
    await advance(1000);
    expect(branchListCalls()).toHaveLength(0);
  });

  it('keeps the locked repository URL when initialUrl is also given', () => {
    renderFlow({ initialUrl: 'https://gitlab.com/acme/other.git', collectionRepositoryUrl: API_URL });

    expect(screen.getByText(API_URL)).toBeInTheDocument();
    expect(screen.queryByLabelText('Repository URL')).not.toBeInTheDocument();
    expect(screen.queryByText('https://gitlab.com/acme/other.git')).not.toBeInTheDocument();
  });

  it('starts empty without initialUrl', async () => {
    renderFlow();

    expect(screen.getByLabelText('Repository URL')).toHaveValue('');
    await advance(1000);
    expect(branchListCalls()).toHaveLength(0);
  });
});
