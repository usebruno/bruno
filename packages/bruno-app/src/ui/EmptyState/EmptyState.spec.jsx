import '@testing-library/jest-dom';
import React, { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import EmptyState from './index';

const theme = themes.light;

const renderEmptyState = (props = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <EmptyState data-testid="empty" title="No results" {...props} />
    </ThemeProvider>
  );

const getEmptyState = () => screen.getByTestId('empty');

describe('EmptyState', () => {
  it('shows the title and the description', () => {
    renderEmptyState({ description: 'Try a different search.' });
    expect(screen.getByText('No results')).toHaveStyle({ color: theme.text });
    expect(screen.getByText('Try a different search.')).toBeInTheDocument();
  });

  it('renders only the parts it is given', () => {
    renderEmptyState();
    expect(getEmptyState().children).toHaveLength(1);
  });

  it('hides the icon from screen readers', () => {
    renderEmptyState({ icon: <svg data-testid="icon" /> });
    expect(screen.getByTestId('icon').parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders the actions', () => {
    renderEmptyState({ actions: <button type="button">Clear search</button> });
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
  });

  it('has less padding in the sm size', () => {
    const { unmount } = renderEmptyState();
    expect(getEmptyState()).toHaveStyle({ padding: '40px 20px' });
    unmount();
    renderEmptyState({ size: 'sm' });
    expect(getEmptyState()).toHaveStyle({ padding: '16px 12px' });
  });

  it('passes the ref, className and other props through', () => {
    const ref = createRef();
    renderEmptyState({ ref, className: 'h-full', role: 'status' });
    expect(ref.current).toBe(getEmptyState());
    expect(getEmptyState()).toHaveClass('h-full');
    expect(getEmptyState()).toHaveAttribute('role', 'status');
  });
});
