import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import NotificationTabs from './NotificationTabs';

const renderTabs = (props = {}) => {
  const handlers = { onTabChange: jest.fn(), onMarkAllRead: jest.fn(), onClearAll: jest.fn() };
  render(
    <ThemeProvider theme={themes.light}>
      <NotificationTabs activeTab="all" unreadCount={2} {...handlers} {...props} />
    </ThemeProvider>
  );
  return handlers;
};

const openMenu = async (user) => {
  await user.click(screen.getByTestId('notifications-menu'));
  await screen.findByRole('menu');
};

describe('NotificationTabs menu', () => {
  it('marks all as read and closes', async () => {
    const user = userEvent.setup();
    const { onMarkAllRead, onClearAll } = renderTabs();

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Mark all as read' }));

    expect(onMarkAllRead).toHaveBeenCalledTimes(1);
    expect(onClearAll).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('clears all from the keyboard', async () => {
    const user = userEvent.setup();
    const { onClearAll } = renderTabs();

    await openMenu(user);
    await waitFor(() => expect(screen.getByRole('menu')).toHaveFocus());
    await user.keyboard('{End}{Enter}');

    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it('does not mark as read when nothing is unread', async () => {
    const user = userEvent.setup();
    const { onMarkAllRead } = renderTabs({ unreadCount: 0 });

    await openMenu(user);
    const item = screen.getByRole('menuitem', { name: 'Mark all as read' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    await user.click(item);

    expect(onMarkAllRead).not.toHaveBeenCalled();
  });
});
