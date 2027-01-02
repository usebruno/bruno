import '@testing-library/jest-dom';
import React, { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import Alert from './index';

const theme = themes.light;

const renderAlert = (props = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <Alert data-testid="alert" {...props}>{props.children ?? 'Message'}</Alert>
    </ThemeProvider>
  );

const getAlert = () => screen.getByTestId('alert');

describe('Alert', () => {
  it('shows the title and the message', () => {
    renderAlert({ title: 'Heading' });
    expect(screen.getByText('Heading')).toBeInTheDocument();
    expect(getAlert()).toHaveTextContent('HeadingMessage');
  });

  it.each(['info', 'success', 'warning', 'danger'])('uses the theme colors for %s', (status) => {
    renderAlert({ status, title: 'Heading' });
    expect(getAlert()).toHaveStyle({ background: theme.status[status].background });
    expect(screen.getByText('Heading')).toHaveStyle({ color: theme.status[status].text });
  });

  it('uses neutral colors for muted', () => {
    renderAlert({ status: 'muted' });
    expect(getAlert()).toHaveStyle({ background: theme.background.surface0 });
  });

  it('interrupts screen readers only for danger', () => {
    const { unmount } = renderAlert({ status: 'danger' });
    expect(getAlert()).toHaveAttribute('role', 'alert');
    unmount();
    renderAlert({ status: 'warning' });
    expect(getAlert()).toHaveAttribute('role', 'status');
  });

  it('can replace or hide the icon', () => {
    const { container, unmount } = renderAlert({ icon: <i data-testid="custom" /> });
    expect(screen.getByTestId('custom')).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    unmount();
    renderAlert({ icon: false });
    expect(getAlert().querySelector('.alert-icon')).not.toBeInTheDocument();
  });

  it('renders the actions', () => {
    renderAlert({ actions: <button type="button">Retry</button> });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('has a close button only with onClose', async () => {
    const { unmount } = renderAlert();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();

    const onClose = jest.fn();
    renderAlert({ onClose });
    const close = screen.getByRole('button', { name: 'Dismiss' });
    expect(close).toHaveAttribute('aria-label', 'Dismiss');
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('passes the ref, className and other props through', () => {
    const ref = createRef();
    renderAlert({ ref, className: 'mb-4', id: 'note' });
    expect(ref.current).toBe(getAlert());
    expect(getAlert()).toHaveClass('mb-4');
    expect(getAlert()).toHaveAttribute('id', 'note');
  });
});
