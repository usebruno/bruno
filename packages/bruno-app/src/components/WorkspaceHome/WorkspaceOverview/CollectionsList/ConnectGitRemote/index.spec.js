import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { connectCollectionToGit } from 'providers/ReduxStore/slices/workspaces/actions';
import ConnectGitRemote from './index';

jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));
jest.mock('components/Modal', () => ({ children, handleConfirm, confirmText }) => (
  <div>
    {children}
    <button onClick={handleConfirm}>{confirmText}</button>
  </div>
));
jest.mock('providers/ReduxStore/slices/workspaces/actions', () => ({
  connectCollectionToGit: jest.fn(() => () => Promise.resolve())
}));

const renderConnect = () => {
  const store = configureStore({
    reducer: (state = { workspaces: { activeWorkspaceUid: 'ws-1' } }) => state
  });
  render(
    <Provider store={store}>
      <ConnectGitRemote collectionPath="/collections/payments" collectionName="Payments" onClose={jest.fn()} />
    </Provider>
  );
};

const submitUrl = (url) => {
  fireEvent.change(screen.getByLabelText('Git Remote URL'), { target: { value: url } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
};

describe('ConnectGitRemote', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    'https://git.company.com/payments.git',
    'https://github.com/usebruno/bruno.git',
    'git@git.company.com:team/payments.git'
  ])('connects %s', async (url) => {
    renderConnect();

    submitUrl(url);

    await waitFor(() => expect(connectCollectionToGit).toHaveBeenCalledWith({
      workspaceUid: 'ws-1',
      collectionPath: '/collections/payments',
      remoteUrl: url
    }));
    expect(screen.queryByText('Enter a valid Git URL')).not.toBeInTheDocument();
  });

  it.each([
    'https://git.company.com',
    'https://jdoe@git.company.com',
    'not-a-url',
    'file:///srv/git/payments.git'
  ])('says %s is not a valid Git URL and does not connect it', async (url) => {
    renderConnect();

    submitUrl(url);

    expect(await screen.findByText('Enter a valid Git URL')).toBeInTheDocument();
    expect(connectCollectionToGit).not.toHaveBeenCalled();
  });
});
