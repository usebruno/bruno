import React from 'react';
import { render } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import { formatResponse } from 'utils/common';
import LargeResponseWarning from '../LargeResponseWarning';
import QueryResultPreview from './QueryResultPreview';
import QueryResult from './index';

jest.mock('../LargeResponseWarning', () => jest.fn(() => null));
jest.mock('./QueryResultPreview', () => jest.fn(() => null));
jest.mock('utils/common', () => ({
  ...jest.requireActual('utils/common'),
  formatResponse: jest.fn(() => 'formatted')
}));
jest.mock('./QueryResultFilter', () => () => null);
jest.mock('providers/Theme/index', () => ({ useTheme: () => ({ displayedTheme: 'light' }) }));
jest.mock('react-redux', () => ({
  useSelector: (selector) => selector({ app: { preferences: { response: { maxPreviewSizeMB: 1 } } } })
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
    const response = { size: 2 * MB, isBodyHeldBack: true, storedRequestUid: 'run-1' };
    renderResult({ item: { uid: 'item-1', response }, data: null, dataBuffer: '' });

    expect(warningProps().item.response).toBe(response);
  });
});

describe('QueryResult formatting', () => {
  const html = '<html><body><p>hello</p></body></html>';
  const props = {
    item: { uid: 'item-1', response: {} },
    data: html,
    dataBuffer: Buffer.from(html).toString('base64'),
    headers: { 'content-type': 'text/html' }
  };
  const previewProps = () => QueryResultPreview.mock.calls.at(-1)[0];

  beforeEach(() => {
    formatResponse.mockClear();
    QueryResultPreview.mockClear();
  });

  it('does not format the response while the preview tab is shown', () => {
    renderResult({ ...props, selectedTab: 'preview' });

    expect(formatResponse).not.toHaveBeenCalled();
    expect(previewProps().data).toBe(html);
  });

  it('formats the response for the editor tab', () => {
    renderResult({ ...props, selectedTab: 'editor' });

    expect(formatResponse).toHaveBeenCalled();
    expect(previewProps().formattedData).toBe('formatted');
  });
});
