import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import CountBadge from './index';

const theme = themes.light;

const renderBadge = (props = {}) => {
  render(
    <ThemeProvider theme={theme}>
      <CountBadge data-testid="badge" {...props}>{props.children ?? 3}</CountBadge>
    </ThemeProvider>
  );
  return screen.getByTestId('badge');
};

describe('CountBadge', () => {
  it('shows the count with the neutral style by default', () => {
    const badge = renderBadge();
    expect(badge).toHaveTextContent('3');
    expect(badge).toHaveStyle({ color: theme.text });
  });

  it('shows zero', () => {
    expect(renderBadge({ children: 0 })).toHaveTextContent('0');
  });

  it('uses the danger color', () => {
    expect(renderBadge({ variant: 'danger' })).toHaveStyle({ color: theme.status.danger.text });
  });

  it('uses the brand color for warning', () => {
    expect(renderBadge({ variant: 'warning' })).toHaveStyle({ color: theme.brand });
  });

  it('is taller in the md size', () => {
    expect(renderBadge({ size: 'md' })).toHaveStyle({ minHeight: '20px' });
  });

  it('passes className through', () => {
    expect(renderBadge({ className: 'ml-1' })).toHaveClass('ml-1');
  });
});
