import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import StatusBadge from './index';

const theme = themes.light;

const renderBadge = (props = {}) => {
  render(
    <ThemeProvider theme={theme}>
      <StatusBadge data-testid="badge" {...props}>Beta</StatusBadge>
    </ThemeProvider>
  );
  return screen.getByTestId('badge');
};

describe('StatusBadge', () => {
  it('is muted by default', () => {
    const badge = renderBadge();
    expect(badge).toHaveTextContent('Beta');
    expect(badge).toHaveStyle({ color: theme.colors.text.muted });
  });

  it.each(['info', 'success', 'warning', 'danger'])('uses the theme color for %s', (status) => {
    expect(renderBadge({ status })).toHaveStyle({ color: theme.status[status].text });
  });

  it('falls back to muted for an unknown status', () => {
    expect(renderBadge({ status: 'unknown' })).toHaveStyle({ color: theme.colors.text.muted });
  });

  it('uses white text in the filled variant', () => {
    expect(renderBadge({ status: 'danger', variant: 'filled' })).toHaveStyle({ color: '#fff' });
  });

  it.each([
    ['a theme key', 'lg', theme.border.radius.lg],
    ['full', 'full', '9999px'],
    ['a CSS value', '20px', '20px']
  ])('accepts %s as radius', (_, radius, expected) => {
    expect(renderBadge({ radius })).toHaveStyle({ borderRadius: expected });
  });

  it('renders the sections around the label', () => {
    const badge = renderBadge({ leftSection: <span>left</span>, rightSection: <span>right</span> });
    expect(badge).toHaveTextContent('leftBetaright');
  });

  it('passes className through', () => {
    expect(renderBadge({ className: 'ml-2' })).toHaveClass('ml-2');
  });
});
