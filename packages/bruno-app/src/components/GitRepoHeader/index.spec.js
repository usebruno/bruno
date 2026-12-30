import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import GitRepoHeader from './index';

const renderHeader = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <GitRepoHeader
        icon={<svg data-testid="tile-icon" />}
        name="bruno"
        testIds={{ root: 'header', name: 'header-name' }}
        {...props}
      >
        <span data-testid="detail">Cloned to ~/Downloads/bruno</span>
      </GitRepoHeader>
    </ThemeProvider>
  );

describe('GitRepoHeader', () => {
  it('shows the icon in a 36px tile, the repo name, and the detail line under the name', () => {
    renderHeader();

    const tile = screen.getByTestId('tile-icon').parentElement;
    expect(getComputedStyle(tile).width).toBe('2.25rem');
    expect(getComputedStyle(tile).height).toBe('2.25rem');
    expect(screen.getByTestId('header-name')).toHaveTextContent('bruno');
    expect(getComputedStyle(screen.getByTestId('header-name')).fontWeight).toBe('600');
    expect(getComputedStyle(screen.getByTestId('detail').parentElement).fontSize).toBe(themes.light.font.size.sm);
  });

  it('shows a badge next to the name', () => {
    renderHeader({ badge: <span data-testid="badge">Private</span> });

    expect(screen.getByTestId('header-name').parentElement).toContainElement(screen.getByTestId('badge'));
  });

  it('passes other props such as tabIndex to the header', () => {
    renderHeader({ tabIndex: -1 });

    expect(screen.getByTestId('header')).toHaveAttribute('tabindex', '-1');
  });
});
