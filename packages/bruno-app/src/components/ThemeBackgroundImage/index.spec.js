import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { Validator } from 'jsonschema';
import ThemeProvider, { useTheme } from 'providers/Theme';
import themes from 'themes/index';
import themeSchema from 'themes/schema';
import ThemeBackgroundImage, { getBackgroundImageStyle } from './index';

jest.mock('react-hot-toast', () => ({ error: jest.fn() }));

const setStoredTheme = ({ mode, darkVariant = 'dark', showBackgroundImage }) => {
  localStorage.setItem('bruno.theme', JSON.stringify(mode));
  localStorage.setItem('bruno.themeVariantDark', JSON.stringify(darkVariant));
  if (showBackgroundImage !== undefined) {
    localStorage.setItem('bruno.themeBackgroundImage', JSON.stringify(showBackgroundImage));
  }
};

let themeContext;
const CaptureTheme = () => {
  themeContext = useTheme();
  return null;
};

const renderApp = () =>
  render(
    <ThemeProvider>
      <CaptureTheme />
      <ThemeBackgroundImage />
    </ThemeProvider>
  );

describe('getBackgroundImageStyle', () => {
  it('returns null when the theme has no background image', () => {
    expect(getBackgroundImageStyle(undefined)).toBeNull();
    expect(getBackgroundImageStyle({ image: '  ' })).toBeNull();
  });

  it('maps JetBrains-style fill and anchor values to CSS', () => {
    const style = getBackgroundImageStyle({ image: 'bg.webp', opacity: 0.2, fill: 'tile', anchor: 'bottom-right' });

    expect(style).toEqual({
      backgroundImage: 'url("bg.webp")',
      backgroundPosition: 'right bottom',
      backgroundSize: 'auto',
      backgroundRepeat: 'repeat',
      opacity: 0.2
    });
  });

  it('defaults to a centered, cover-scaled image at low opacity', () => {
    const style = getBackgroundImageStyle({ image: 'bg.webp' });

    expect(style.backgroundSize).toBe('cover');
    expect(style.backgroundPosition).toBe('center');
    expect(style.opacity).toBe(0.15);
  });

  it('clamps opacity and escapes characters that would break out of url()', () => {
    const style = getBackgroundImageStyle({ image: 'a"b.webp', opacity: 4 });

    expect(style.opacity).toBe(1);
    expect(style.backgroundImage).toBe('url("a%22b.webp")');
  });
});

describe('ThemeBackgroundImage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders nothing for themes without a background image', () => {
    setStoredTheme({ mode: 'dark', darkVariant: 'dark' });
    renderApp();

    expect(screen.queryByTestId('theme-background-image')).not.toBeInTheDocument();
  });

  it('renders a non-interactive overlay for Candy Cane Snowfall', () => {
    setStoredTheme({ mode: 'dark', darkVariant: 'candy-cane-snowfall' });
    renderApp();

    const overlay = screen.getByTestId('theme-background-image');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(overlay).toHaveStyle({ opacity: '0.14' });
    expect(overlay.style.backgroundImage).toContain('test-file-stub');
  });

  it('hides the overlay when the user turns background images off', () => {
    setStoredTheme({ mode: 'dark', darkVariant: 'candy-cane-snowfall' });
    renderApp();
    expect(screen.getByTestId('theme-background-image')).toBeInTheDocument();

    act(() => themeContext.setShowBackgroundImage(false));

    expect(screen.queryByTestId('theme-background-image')).not.toBeInTheDocument();
    expect(localStorage.getItem('bruno.themeBackgroundImage')).toBe('false');
  });
});

describe('built-in themes', () => {
  it.each(Object.keys(themes))('%s passes the theme schema', (themeId) => {
    const result = new Validator().validate(themes[themeId], themeSchema);
    expect(result.errors.map((e) => e.stack)).toEqual([]);
  });
});
