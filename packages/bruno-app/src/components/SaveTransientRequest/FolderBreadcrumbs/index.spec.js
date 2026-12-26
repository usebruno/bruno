import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import FolderBreadcrumbs from './index';

const folders = ['Users', 'Admin', 'Roles'].map((name) => ({ uid: name.toLowerCase(), name }));

const renderBreadcrumbs = (breadcrumbs) => {
  const onNavigateToBreadcrumb = jest.fn();
  render(
    <ThemeProvider theme={themes.light}>
      <FolderBreadcrumbs
        collectionName="API"
        breadcrumbs={breadcrumbs}
        isAtRoot={breadcrumbs.length === 0}
        onNavigateToRoot={jest.fn()}
        onNavigateToBreadcrumb={onNavigateToBreadcrumb}
      />
    </ThemeProvider>
  );
  return { onNavigateToBreadcrumb };
};

describe('FolderBreadcrumbs', () => {
  it('lists the parent folders in the menu and navigates to the chosen one', async () => {
    const user = userEvent.setup();
    const { onNavigateToBreadcrumb } = renderBreadcrumbs(folders);

    await user.click(screen.getByTestId('breadcrumb-collapsed'));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Users', 'Admin']);
    await user.click(items[1]);

    expect(onNavigateToBreadcrumb).toHaveBeenCalledTimes(1);
    expect(onNavigateToBreadcrumb).toHaveBeenCalledWith(1);
  });

  it('shows no menu for a single folder', () => {
    renderBreadcrumbs(folders.slice(0, 1));
    expect(screen.queryByTestId('breadcrumb-collapsed')).not.toBeInTheDocument();
  });
});
