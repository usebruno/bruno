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
import { cloneGitRepository } from 'providers/ReduxStore/slices/collections/actions';
import CloneGitRepository from './index';

const mockListBranches = (url) => window.ipcRenderer.invoke('renderer:list-remote-branches-for-url', { url });

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectory: jest.fn(),
  cloneGitRepository: jest.fn(),
  fetchBranchesForRepositoryUrl: (url) => () => mockListBranches(url),
  findCollectionsInClonedRepository: jest.fn(),
  openMultipleCollections: jest.fn()
}));

const SSH_URL = 'git@github.com:acme/api.git';
const NO_SSH_KEY = 'Error invoking remote method \'renderer:list-remote-branches-for-url\': Error: git@github.com: Permission denied (publickey).\r\nfatal: Could not read from remote repository.\r\n\r\nPlease make sure you have the correct access rights\r\nand the repository exists.';
const UNTRUSTED_HOST = 'Host key verification failed.\r\nfatal: Could not read from remote repository.';

const createStore = () =>
  configureStore({
    reducer: {
      app: () => ({
        gitVersion: '2.40.0',
        gitOperationProgress: {},
        preferences: { general: { defaultLocation: '/home/user/collections' } }
      }),
      workspaces: () => ({ workspaces: [], activeWorkspaceUid: null })
    }
  });

const renderFlow = () =>
  render(
    <Provider store={createStore()}>
      <ThemeProvider theme={themes.light}>
        <CloneGitRepository onClose={jest.fn()} onFinish={jest.fn()} variant="inline" />
      </ThemeProvider>
    </Provider>
  );

describe('CloneGitRepository SSH access hint', () => {
  let branchResponses;

  beforeAll(() => {
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    branchResponses = {};
    window.ipcRenderer = {
      invoke: jest.fn((channel, { url }) => branchResponses[url] || Promise.resolve({ branches: [], defaultBranch: '' }))
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete window.ipcRenderer;
  });

  const failListing = async (url, message) => {
    branchResponses[url] = Promise.reject(new Error(message));
    renderFlow();
    fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: url } });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
  };

  it.each([
    ['there is no SSH key', NO_SSH_KEY],
    ['the host key is not trusted', UNTRUSTED_HOST],
    ['there is no SSH program', 'error: cannot run ssh: No such file or directory\nfatal: unable to fork']
  ])('says SSH is not set up and gives the HTTPS link when %s', async (_label, message) => {
    await failListing(SSH_URL, message);

    expect(screen.getByTestId('clone-git-repository-ssh-access-hint')).toHaveTextContent(
      'This SSH link needs SSH access set up on this computer, so branches can\'t be listed and the clone will fail. Use the HTTPS link instead: https://github.com/acme/api.git'
    );
    expect(screen.queryByText(/Cloning will use the default branch/)).toBeNull();
  });

  it('asks for the repository\'s HTTPS link when it cannot be worked out from the SSH link', async () => {
    await failListing('ssh://git@git.internal:7999/team/repo.git', NO_SSH_KEY);

    expect(screen.getByTestId('clone-git-repository-ssh-access-hint')).toHaveTextContent(
      'This SSH link needs SSH access set up on this computer, so branches can\'t be listed and the clone will fail. Use the repository\'s HTTPS link instead.'
    );
  });

  it.each([
    ['the host cannot be reached', 'fatal: unable to access \'https://github.com/\': Failed to connect to github.com port 443'],
    ['the host key has changed', 'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\nHost key verification failed.\r\nfatal: Could not read from remote repository.']
  ])('keeps the default-branch hint when %s', async (_label, message) => {
    await failListing(SSH_URL, message);

    expect(screen.queryByTestId('clone-git-repository-ssh-access-hint')).toBeNull();
    expect(screen.getByText('Branches could not be listed for this repository. Cloning will use the default branch.')).toBeInTheDocument();
  });

  it('still lets the user try the clone', async () => {
    cloneGitRepository.mockImplementation(() => () => Promise.resolve());
    await failListing(SSH_URL, NO_SSH_KEY);

    await act(async () => {
      fireEvent.click(screen.getByTestId('clone-git-inline-confirm'));
    });

    expect(cloneGitRepository).toHaveBeenCalledWith(expect.objectContaining({ url: SSH_URL }));
  });
});
