import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import { ThemeContext } from 'providers/Theme';
import themes from 'themes/index';
import TagList from './index';

jest.mock('components/SingleLineEditor/index', () => () => null);

const renderTags = (props = {}) => {
  const handleRemoveTag = jest.fn();
  render(
    <ThemeContext.Provider value={{ theme: themes.light, displayedTheme: 'light' }}>
      <ThemeProvider theme={themes.light}>
        <TagList tags={['smoke', 'login']} handleAddTag={jest.fn()} handleRemoveTag={handleRemoveTag} {...props} />
      </ThemeProvider>
    </ThemeContext.Provider>
  );
  return { handleRemoveTag };
};

describe('TagList', () => {
  it('removes only the tag whose button is clicked', async () => {
    const { handleRemoveTag } = renderTags();
    await userEvent.click(screen.getByRole('button', { name: 'Remove login' }));
    expect(handleRemoveTag).toHaveBeenCalledTimes(1);
    expect(handleRemoveTag).toHaveBeenCalledWith('login');
  });

  it('does not remove a tag when its label is clicked', async () => {
    const { handleRemoveTag } = renderTags();
    await userEvent.click(screen.getByText('smoke'));
    expect(handleRemoveTag).not.toHaveBeenCalled();
  });

  it('has no remove button on inherited tags', async () => {
    renderTags({ inheritedTags: [{ tag: 'api', folder: { name: 'Users' } }] });
    await userEvent.click(screen.getByTestId('inherited-tags-toggle'));
    const inherited = screen.getByTestId('inherited-tag');
    expect(inherited).toHaveTextContent('api');
    expect(within(inherited).queryByRole('button')).not.toBeInTheDocument();
  });
});
