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

    it('clones the SSH URL when Enter is pressed in its field', async () => {
      renderClone(props);

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');
      fireEvent.keyDown(screen.getByTestId('clone-git-repository-ssh-url'), { key: 'Enter', code: 'Enter', keyCode: 13 });

      await waitFor(() => expect(cloneGitRepository).toHaveBeenCalledTimes(2));
      expect(cloneGitRepository).toHaveBeenLastCalledWith(expect.objectContaining({ url: SSH_URL, sshKeyName: 'id_ed25519' }));
    });

    it('goes back from the SSH offer to the form with the typed URL kept', async () => {
      renderClone(props);

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');
      fireEvent.click(screen.getByTestId('clone-git-repository-modal-back-btn'));

      expect(screen.queryByTestId('clone-git-repository-ssh-fallback')).toBeNull();
      expect(screen.getByLabelText('Repository URL')).toHaveValue(HTTPS_URL);
    });

    it('goes back to the SSH offer after the SSH clone fails', async () => {
      cloneGitRepository.mockReturnValueOnce(() => Promise.reject(new Error('git@github.com: Permission denied (publickey).')));
      renderClone(props);

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');
      fireEvent.click(screen.getByRole('button', { name: 'Clone' }));
      expect(await screen.findByText('Cloning failed')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('clone-git-repository-modal-back-btn'));

      expect(screen.getByTestId('clone-git-repository-ssh-url')).toHaveValue(SSH_URL);
    });

    it('shows the clone error when the SSH URL is edited into something that is not a Git URL', async () => {
      const onBusyChange = jest.fn();
      renderClone({ ...props, onBusyChange });

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');
      fireEvent.change(screen.getByTestId('clone-git-repository-ssh-url'), { target: { value: 'not a url' } });
      fireEvent.click(screen.getByRole('button', { name: 'Clone' }));

      expect(await screen.findByText('Cloning failed')).toBeInTheDocument();
      expect(toast.custom).toHaveBeenCalledTimes(1);
      expect(cloneGitRepository).toHaveBeenCalledTimes(1);
      expect(onBusyChange.mock.calls).toEqual([[true], [false], [true], [false]]);
    });
  });

  it('gives the SSH key picker the same height as the SSH URL field on the Git page', async () => {
    cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
    listSshKeys.mockReturnValue(() => Promise.resolve(['id_ed25519']));
    renderClone({ variant: 'inline' });

    typeUrlAndClone();
    await screen.findByTestId('clone-git-repository-ssh-fallback');

    expect(getComputedStyle(screen.getByTestId('clone-git-repository-ssh-key-select')).height)
      .toBe(getComputedStyle(screen.getByTestId('clone-git-repository-ssh-url')).height);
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

  describe('footer', () => {
    const failClone = () => cloneGitRepository.mockReturnValueOnce(() => Promise.reject(new Error('repository not found')));

    it('shows Back with an arrow in the inline footer after a failed clone, with Close and no Cancel', async () => {
      failClone();
      renderClone({ variant: 'inline' });

      typeUrlAndClone();
      await screen.findByText('Cloning failed');

      const back = screen.getByTestId('clone-git-repository-modal-back-btn');
      expect(screen.getByTestId('clone-git-inline-footer').firstChild).toContainElement(back);
      expect(back.querySelector('svg')).not.toBeNull();
      expect(screen.getByTestId('clone-git-inline-confirm')).toHaveTextContent('Close');
      expect(screen.queryByTestId('clone-git-inline-cancel')).toBeNull();

      fireEvent.click(back);
      expect(screen.getByLabelText('Repository URL')).toBeInTheDocument();
    });

    it('keeps the plain Back without an arrow in the modal after a failed clone', async () => {
      failClone();
      renderClone();

      typeUrlAndClone();
      await screen.findByText('Cloning failed');

      expect(screen.getByTestId('clone-git-repository-modal-back-btn').querySelector('svg')).toBeNull();
    });

    it('shows Back with an arrow in the inline footer on the SSH offer', async () => {
      cloneGitRepository.mockReturnValueOnce(() => Promise.reject(NO_CREDENTIALS_ERROR));
      listSshKeys.mockReturnValue(() => Promise.resolve(['id_ed25519']));
      renderClone({ variant: 'inline' });

      typeUrlAndClone();
      await screen.findByTestId('clone-git-repository-ssh-fallback');

      const back = screen.getByTestId('clone-git-repository-modal-back-btn');
      expect(screen.getByTestId('clone-git-inline-footer').firstChild).toContainElement(back);
      expect(back.querySelector('svg')).not.toBeNull();
    });

    it('shows the selected count number in the text colour in the inline footer', async () => {
      renderClone({ variant: 'inline' });

      typeUrlAndClone();
      await screen.findByRole('button', { name: 'Open' });

      const count = screen.getByTestId('clone-git-selected-count');
      expect(count).toHaveTextContent('0 of 2 selected');
      expect(getComputedStyle(count.querySelector('span')).color).toBe(getComputedStyle(count).color);
    });

    it('keeps the selected count number highlighted in the modal', async () => {
      renderClone();

      typeUrlAndClone();
      await screen.findByRole('button', { name: 'Open' });

      const count = screen.getByTestId('clone-git-selected-count');
      expect(getComputedStyle(count.querySelector('span')).color).not.toBe(getComputedStyle(count).color);
    });
  });

  describe('repo header after a clone', () => {
    it('shows the repo name and where it was cloned, with the home folder as ~, above the list in the inline tab', async () => {
      renderClone({ variant: 'inline', homePath: '/collections' });

      typeUrlAndClone();
      await screen.findByRole('button', { name: 'Open' });

      expect(screen.getByTestId('clone-git-repo-header-name')).toHaveTextContent('api');
      expect(screen.getByTestId('clone-git-repo-header')).toHaveTextContent('Cloned to ~/api');
      expect(screen.queryByTestId('selection-heading')).toBeNull();
      expect(screen.getByTestId('selection-search-input')).toHaveAttribute('placeholder', 'Search collections');
    });

    it('shows the full path when it is outside the home folder', async () => {
      renderClone({ variant: 'inline', homePath: '/Users/me' });

      typeUrlAndClone();
      await screen.findByRole('button', { name: 'Open' });

      expect(screen.getByTestId('clone-git-repo-header')).toHaveTextContent('Cloned to /collections/api');
    });

    it('shows the repo header when the cloned repo has no collections', async () => {
      findCollectionsInClonedRepository.mockReturnValue(() => Promise.resolve({ items: [], skippedItems: [] }));
      renderClone({ variant: 'inline', homePath: '/collections' });

      typeUrlAndClone();
      await screen.findByText('No Bruno collections were found in this repository.');

      expect(screen.getByTestId('clone-git-repo-header')).toHaveTextContent('Cloned to ~/api');
    });

    it('keeps the modal as it is: no repo header and the Collections heading', async () => {
      renderClone({ homePath: '/collections' });

      typeUrlAndClone();
      await screen.findByRole('button', { name: 'Open' });

      expect(screen.queryByTestId('clone-git-repo-header')).toBeNull();
      expect(screen.getByTestId('selection-heading')).toBeInTheDocument();
    });
  });

  describe.each([
    ['modal', {}],
    ['inline', { variant: 'inline' }]
  ])('focus after Back (%s)', (_variant, props) => {
    it('puts the focus back in the URL field so Enter works again', async () => {
      cloneGitRepository.mockReturnValueOnce(() => Promise.reject(new Error('repository not found')));
      renderClone(props);

      typeUrlAndClone();
      await screen.findByText('Cloning failed');
      screen.getByTestId('clone-git-repository-modal-back-btn').focus();
      fireEvent.click(screen.getByTestId('clone-git-repository-modal-back-btn'));

      expect(document.activeElement).toBe(screen.getByLabelText('Repository URL'));
    });
  });

  it('shows the full cloned path on hover of the Cloned to line', async () => {
    renderClone({ variant: 'inline', homePath: '/collections' });

    typeUrlAndClone();
    await screen.findByRole('button', { name: 'Open' });

    expect(screen.getByTitle('/collections/api')).toHaveTextContent('Cloned to ~/api');
  });
});
