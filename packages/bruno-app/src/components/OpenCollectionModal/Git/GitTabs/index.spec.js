import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import GitTabs from './index';

const GIT_SOURCES = [
  { id: 'github', label: 'GitHub', panelTestId: 'github-panel', content: <input aria-label="Search GitHub" /> },
  { id: 'gitlab', label: 'GitLab', panelTestId: 'gitlab-panel', content: <input aria-label="Search GitLab" /> },
  { id: 'git-url', label: 'Git repo URL', panelTestId: 'git-url-panel', content: <input aria-label="Repository URL" /> }
];

const renderGitTabs = ({ activeId = 'github', locked = false } = {}) => {
  const onSelect = jest.fn();
  render(
    <ThemeProvider>
      <GitTabs tabs={GIT_SOURCES} activeId={activeId} onSelect={onSelect} locked={locked} />
    </ThemeProvider>
  );
  return { onSelect };
};

const tab = (name) => screen.getByRole('tab', { name });

describe('GitTabs', () => {
  it('shows one tab per source and marks the active one as selected', () => {
    renderGitTabs({ activeId: 'github' });

    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(tab('GitHub')).toHaveAttribute('aria-selected', 'true');
    expect(tab('GitLab')).toHaveAttribute('aria-selected', 'false');
    expect(tab('Git repo URL')).toHaveAttribute('aria-selected', 'false');
  });

  it('puts only the active tab in the Tab order', () => {
    renderGitTabs({ activeId: 'github' });

    expect(tab('GitHub')).toHaveAttribute('tabindex', '0');
    expect(tab('GitLab')).toHaveAttribute('tabindex', '-1');
    expect(tab('Git repo URL')).toHaveAttribute('tabindex', '-1');
  });

  it('keeps every panel mounted but shows only the active one', () => {
    renderGitTabs({ activeId: 'github' });

    expect(screen.getByTestId('github-panel')).not.toHaveClass('hidden');
    expect(screen.getByTestId('github-panel')).not.toHaveAttribute('inert');
    expect(screen.getByTestId('gitlab-panel')).toHaveClass('hidden');
    expect(screen.getByTestId('gitlab-panel')).toHaveAttribute('inert');
    expect(screen.getByRole('textbox', { name: 'Search GitLab', hidden: true })).toBeInTheDocument();
  });

  it('links each tab to its panel', () => {
    renderGitTabs();

    const gitlabTab = tab('GitLab');
    const gitlabPanel = screen.getByTestId('gitlab-panel');

    expect(gitlabTab).toHaveAttribute('aria-controls', gitlabPanel.id);
    expect(gitlabPanel).toHaveAttribute('aria-labelledby', gitlabTab.id);
  });

  it('selects another tab when it is clicked', () => {
    const { onSelect } = renderGitTabs({ activeId: 'github' });

    fireEvent.click(tab('GitLab'));

    expect(onSelect).toHaveBeenCalledWith('gitlab');
  });

  it('does nothing when the active tab is clicked', () => {
    const { onSelect } = renderGitTabs({ activeId: 'github' });

    fireEvent.click(tab('GitHub'));

    expect(onSelect).not.toHaveBeenCalled();
  });

  describe('while locked', () => {
    it('marks the other tabs as disabled', () => {
      renderGitTabs({ activeId: 'github', locked: true });

      expect(tab('GitHub')).not.toHaveAttribute('aria-disabled');
      expect(tab('GitLab')).toHaveAttribute('aria-disabled', 'true');
      expect(tab('Git repo URL')).toHaveAttribute('aria-disabled', 'true');
    });

    it('ignores clicks on the other tabs', () => {
      const { onSelect } = renderGitTabs({ activeId: 'github', locked: true });

      fireEvent.click(tab('GitLab'));

      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  describe('keyboard', () => {
    it('moves focus to the next tab with ArrowRight, wrapping from the last tab to the first', () => {
      renderGitTabs();
      tab('GitHub').focus();

      fireEvent.keyDown(tab('GitHub'), { key: 'ArrowRight' });
      expect(tab('GitLab')).toHaveFocus();

      fireEvent.keyDown(tab('GitLab'), { key: 'ArrowRight' });
      expect(tab('Git repo URL')).toHaveFocus();

      fireEvent.keyDown(tab('Git repo URL'), { key: 'ArrowRight' });
      expect(tab('GitHub')).toHaveFocus();
    });

    it('moves focus to the previous tab with ArrowLeft, wrapping from the first tab to the last', () => {
      renderGitTabs();
      tab('GitHub').focus();

      fireEvent.keyDown(tab('GitHub'), { key: 'ArrowLeft' });

      expect(tab('Git repo URL')).toHaveFocus();
    });

    it('moves focus to the last tab with End and to the first tab with Home', () => {
      renderGitTabs();
      tab('GitHub').focus();

      fireEvent.keyDown(tab('GitHub'), { key: 'End' });
      expect(tab('Git repo URL')).toHaveFocus();

      fireEvent.keyDown(tab('Git repo URL'), { key: 'Home' });
      expect(tab('GitHub')).toHaveFocus();
    });

    it('only moves focus and does not select the focused tab', () => {
      const { onSelect } = renderGitTabs({ activeId: 'github' });
      tab('GitHub').focus();

      fireEvent.keyDown(tab('GitHub'), { key: 'ArrowRight' });

      expect(onSelect).not.toHaveBeenCalled();
    });
  });
});
