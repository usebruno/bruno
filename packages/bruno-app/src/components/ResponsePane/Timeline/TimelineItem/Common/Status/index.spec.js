import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import Status from './index';

const theme = themes.light;

const renderStatus = (props) =>
  render(
    <ThemeProvider theme={theme}>
      <Status {...props} />
    </ThemeProvider>
  );

const getPill = () => screen.getByTestId('timeline-status');

describe('Timeline Status', () => {
  describe('numeric HTTP codes', () => {
    it('colors 2xx as success and shows a tinted background', () => {
      renderStatus({ statusCode: 200 });
      const pill = getPill();
      expect(pill).toHaveTextContent('200');
      expect(pill).toHaveStyle({ color: theme.status.success.text });
      expect(pill).not.toHaveStyle({ background: 'transparent' });
    });

    it('colors 3xx as warning', () => {
      renderStatus({ statusCode: 301 });
      expect(getPill()).toHaveStyle({ color: theme.status.warning.text });
    });

    it('colors 4xx as error', () => {
      renderStatus({ statusCode: 404 });
      expect(getPill()).toHaveStyle({ color: theme.status.danger.text });
    });

    it('colors 5xx as error', () => {
      renderStatus({ statusCode: 503 });
      expect(getPill()).toHaveStyle({ color: theme.status.danger.text });
    });
  });

  describe('string codes (pre-send network failures)', () => {
    it('renders ECONNREFUSED in muted/gray (not red)', () => {
      renderStatus({ statusCode: 'ECONNREFUSED' });
      const pill = getPill();
      expect(pill).toHaveTextContent('ECONNREFUSED');
      expect(pill).toHaveStyle({ color: theme.colors.text.muted });
      // String codes still get a tinted pill background so they're visible
      expect(pill).not.toHaveStyle({ background: 'transparent' });
    });

    it('renders "Error" in muted/gray', () => {
      renderStatus({ statusCode: 'Error' });
      const pill = getPill();
      expect(pill).toHaveTextContent('Error');
      expect(pill).toHaveStyle({ color: theme.colors.text.muted });
    });

    it('renders ETIMEDOUT in muted/gray', () => {
      renderStatus({ statusCode: 'ETIMEDOUT' });
      expect(getPill()).toHaveStyle({ color: theme.colors.text.muted });
    });
  });

  describe('unknown / absent codes', () => {
    it('renders nothing visible when statusCode is undefined', () => {
      renderStatus({ statusCode: undefined });
      const pill = getPill();
      // Pill still mounts but has transparent background and no text
      expect(pill).toBeInTheDocument();
      expect(pill.textContent).toBe('');
      expect(pill).toHaveStyle({ background: 'transparent' });
    });

    it('keeps background transparent when statusCode is 0 (no real status)', () => {
      renderStatus({ statusCode: 0 });
      const pill = getPill();
      expect(pill).toHaveStyle({ background: 'transparent' });
    });

    it('keeps background transparent for empty string', () => {
      renderStatus({ statusCode: '' });
      const pill = getPill();
      expect(pill).toHaveStyle({ background: 'transparent' });
    });
  });
});
