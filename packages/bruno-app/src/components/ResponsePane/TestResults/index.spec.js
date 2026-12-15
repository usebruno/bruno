import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import TestResults from './index';

const theme = {
  text: '#333',
  colors: { text: { green: '#16a34a', danger: '#ef4444', muted: '#999' } },
  sidebar: { collection: { item: { hoverBg: '#eee' } }, dropdownIcon: { color: '#666' } }
};

describe('TestResults', () => {
  it.each([
    ['plain failure', 'plain failure'],
    [{ message: 'nested failure' }, 'nested failure'],
    [{ message: { toString: 0, detail: 'failure' } }, 'failure'],
    [{ message: ['diagnostic', BigInt(1)] }, 'diagnostic,1'],
    [{ message: { toString: 0, value: BigInt(1) } }, 'Unknown error']
  ])('renders error case %# as text', (error, expected) => {
    const result = { uid: 'r1', description: 'check', status: 'fail', error };
    render(
      <ThemeProvider theme={theme}>
        <TestResults item={{ uid: 'item-1' }} results={[result]} />
      </ThemeProvider>
    );

    expect(screen.getByRole('alert')).toHaveTextContent(expected);
  });
});
