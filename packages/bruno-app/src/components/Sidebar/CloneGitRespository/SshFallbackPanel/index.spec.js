import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import SshFallbackPanel from './index';

const renderPanel = (props = {}) => render(
  <ThemeProvider>
    <SshFallbackPanel
      failureReason="Device not configured"
      rawError="fatal: could not read Username for 'https://github.com': Device not configured"
      sshKeys={['id_ed25519', 'id_rsa']}
      sshKeyName="id_ed25519"
      onSshKeyNameChange={jest.fn()}
      repositoryUrl="git@github.com:org/repo.git"
      onRepositoryUrlChange={jest.fn()}
      {...props}
    />
  </ThemeProvider>
);

describe('SshFallbackPanel', () => {
  it('offers the given key and the SSH url for the retry', () => {
    renderPanel();

    expect(screen.getByTestId('clone-git-repository-ssh-fallback-title')).toHaveTextContent('Use your SSH credentials instead?');
    expect(screen.getByTestId('clone-git-repository-ssh-key-select')).toHaveTextContent('id_ed25519');
    expect(screen.getByTestId('clone-git-repository-ssh-url')).toHaveValue('git@github.com:org/repo.git');
  });

  it('reveals the raw git error behind Show details', () => {
    renderPanel();

    expect(screen.queryByTestId('clone-git-repository-ssh-fallback-details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('clone-git-repository-ssh-fallback-details-toggle'));
    expect(screen.getByTestId('clone-git-repository-ssh-fallback-details')).toHaveTextContent('Device not configured');
    expect(screen.getByTestId('clone-git-repository-ssh-fallback-details-toggle')).toHaveTextContent('Hide details');
  });

  it('shows a picked key as the selected account', () => {
    renderPanel({ sshKeyName: 'id_rsa' });

    expect(screen.getByTestId('clone-git-repository-ssh-key-select')).toHaveTextContent('id_rsa');
  });
});
