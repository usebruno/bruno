import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import toast from 'react-hot-toast';
import { isWindowsOS } from 'utils/common/platform';
import {
  cloneGitRepository,
  findCollectionsInClonedRepository,
  listSshKeys,
  openMultipleCollections
} from 'providers/ReduxStore/slices/collections/actions';
import CloneGitRepository from './index';

jest.mock('nanoid', () => ({ customAlphabet: () => () => 'mock-id' }));
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn(), custom: jest.fn() }
}));
jest.mock('utils/common/platform', () => ({
  ...jest.requireActual('utils/common/platform'),
  isWindowsOS: jest.fn(() => false)
}));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  browseDirectory: jest.fn(),
  cloneGitRepository: jest.fn(),
  fetchBranchesForRepositoryUrl: jest.fn(() => () => Promise.resolve({ branches: [], defaultBranch: '' })),
  findCollectionsInClonedRepository: jest.fn(),
  listSshKeys: jest.fn(),
  openMultipleCollections: jest.fn(() => () => Promise.resolve())
}));

const HTTPS_URL = 'https://github.com/acme/api.git';
const SSH_URL = 'git@github.com:acme/api.git';
const NO_CREDENTIALS_ERROR = new Error('fatal: could not read Username for \'https://github.com\': terminal prompts disabled');

const payments = { name: 'Payments', pathname: '/collections/api/payments' };
const orders = { name: 'Orders', pathname: '/collections/api/orders' };

const renderClone = (props = {}) => {
  const store = configureStore({
    reducer: {
      app: (state = {}) => state,
      workspaces: (state = {}) => state
    },
    preloadedState: {
      app: { gitVersion: '2.43.0', gitOperationProgress: {}, preferences: { general: { defaultLocation: '/collections' } } },
      workspaces: { workspaces: [], activeWorkspaceUid: null }
    }
  });
  render(
    <Provider store={store}>
      <ThemeProvider>
        <CloneGitRepository onClose={jest.fn()} onFinish={jest.fn()} {...props} />
      </ThemeProvider>
    </Provider>
  );
};

const typeUrlAndClone = (url = HTTPS_URL) => {
  fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value: url } });
  fireEvent.click(screen.getByRole('button', { name: 'Clone' }));
};

describe('CloneGitRepository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    isWindowsOS.mockReturnValue(false);
    cloneGitRepository.mockReturnValue(() => Promise.resolve());
    findCollectionsInClonedRepository.mockReturnValue(() => Promise.resolve({ items: [payments, orders], skippedItems: [] }));
  });

  it('opens the ticked collections from the cloned repository and has them recorded in Recents', async () => {
    renderClone();

    typeUrlAndClone();
    await screen.findByRole('button', { name: 'Open' });

    fireEvent.click(screen.getByRole('checkbox', { name: /Payments/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    expect(openMultipleCollections).toHaveBeenCalledWith([payments.pathname], { recordRecent: true });
  });

  describe.each([
    ['modal', {}],
    ['inline', { variant: 'inline' }]
  ])('when an https clone fails because git cannot ask for a username (%s)', (_variant, props) => {
    beforeEach(() => {
      cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
      listSshKeys.mockReturnValue(() => Promise.resolve(['id_ed25519', 'work']));
    });

    it('offers to clone over SSH with the first key and the SSH form of the URL', async () => {
      renderClone(props);

      typeUrlAndClone();

      expect(await screen.findByTestId('clone-git-repository-ssh-fallback')).toBeInTheDocument();
      expect(screen.getByTestId('clone-git-repository-ssh-url')).toHaveValue(SSH_URL);
      expect(screen.getByTestId('clone-git-repository-ssh-key-select')).toHaveTextContent('id_ed25519');
      expect(toast.custom).not.toHaveBeenCalled();
    });

    it('clones the SSH URL with the picked key when Clone is pressed again', async () => {
      renderClone(props);

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');
      fireEvent.click(screen.getByRole('button', { name: 'Clone' }));

      await waitFor(() => expect(cloneGitRepository).toHaveBeenCalledTimes(2));
      expect(cloneGitRepository).toHaveBeenLastCalledWith(
        expect.objectContaining({ url: SSH_URL, path: '/collections/api', sshKeyName: 'id_ed25519' })
      );
      expect(await screen.findByRole('button', { name: 'Open' })).toBeInTheDocument();
    });
  });

  it('frees the Git page while the SSH offer is shown, and marks it busy again for the SSH clone', async () => {
    const onBusyChange = jest.fn();
    cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
    listSshKeys.mockReturnValue(() => Promise.resolve(['id_ed25519']));
    renderClone({ variant: 'inline', onBusyChange });

    typeUrlAndClone();
    await screen.findByTestId('clone-git-repository-ssh-fallback');

    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);

    fireEvent.click(screen.getByRole('button', { name: 'Clone' }));
    await screen.findByRole('button', { name: 'Open' });

    expect(onBusyChange.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it('shows the clone error and no SSH offer when there are no SSH keys', async () => {
    cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
    listSshKeys.mockReturnValue(() => Promise.resolve([]));
    renderClone({ variant: 'inline' });

    typeUrlAndClone();

    expect(await screen.findByText('Cloning failed')).toBeInTheDocument();
    expect(toast.custom).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('clone-git-repository-ssh-fallback')).toBeNull();
  });

  it('does not look for SSH keys on Windows', async () => {
    isWindowsOS.mockReturnValue(true);
    cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
    renderClone({ variant: 'inline' });

    typeUrlAndClone();

    expect(await screen.findByText('Cloning failed')).toBeInTheDocument();
    expect(listSshKeys).not.toHaveBeenCalled();
  });
});
