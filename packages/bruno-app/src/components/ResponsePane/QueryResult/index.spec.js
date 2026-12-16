import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import LargeResponseWarning from '../LargeResponseWarning';
import QueryResult from './index';

jest.mock('../LargeResponseWarning', () => jest.fn(({ onRevealResponse }) =>
  require('react').createElement('button', { onClick: onRevealResponse }, 'Reveal large response')
));
jest.mock('./QueryResultPreview', () => () => null);
jest.mock('./QueryResultFilter', () => () =>
  require('react').createElement('div', { 'data-testid': 'query-result-filter' })
);
jest.mock('providers/Theme/index', () => ({ useTheme: () => ({ displayedTheme: 'light' }) }));
jest.mock('react-redux', () => ({
  useSelector: (selector) => selector({ app: { preferences: { response: { maxPreviewSizeMB: 10 } } } })
}));

const MB = 1024 * 1024;

const renderResult = (props) => render(
  <ThemeProvider theme={themes.light}>
    <QueryResult headers={{}} {...props} />
  </ThemeProvider>
);

const warningProps = () => LargeResponseWarning.mock.calls.at(-1)[0];

describe('QueryResult large response warning', () => {
  beforeEach(() => LargeResponseWarning.mockClear());

  it('hands the warning the item\'s response', () => {
    const response = { size: 20 * MB, isBodyHeldBack: true, storedIn: 'runner', storedRequestUid: 'run-1' };
    renderResult({ item: { uid: 'item-1', response }, data: null, dataBuffer: '' });

    expect(warningProps().item.response).toBe(response);
  });
});

describe('QueryResult JSONPath filter', () => {
  const jsonProps = (size) => ({
    item: { uid: `item-${size}`, response: { size } },
    data: '{}',
    dataBuffer: Buffer.from('{}').toString('base64'),
    selectedFormat: 'json',
    selectedTab: 'editor'
  });

  it('keeps JSONPath available for small JSON responses', () => {
    renderResult(jsonProps(100));

    expect(screen.queryByTestId('query-result-filter')).not.toBeNull();
  });

  it('hides JSONPath when a large JSON response bypasses formatting', () => {
    renderResult(jsonProps(2 * MB));

    expect(screen.queryByTestId('query-result-filter')).toBeNull();
  });
});
