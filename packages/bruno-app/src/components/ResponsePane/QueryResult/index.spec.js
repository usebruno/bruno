import React from 'react';
import { render } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import LargeResponseWarning from '../LargeResponseWarning';
import QueryResult from './index';

jest.mock('../LargeResponseWarning', () => jest.fn(() => null));
jest.mock('./QueryResultPreview', () => () => null);
jest.mock('./QueryResultFilter', () => () => null);
jest.mock('providers/Theme/index', () => ({ useTheme: () => ({ displayedTheme: 'light' }) }));
jest.mock('react-redux', () => ({
  useSelector: (selector) => selector({ app: { preferences: { response: { maxPreviewSizeMB: 1 } } } })
}));

const MB = 1024 * 1024;
const largeBody = 'A'.repeat(2 * MB);

const renderResult = (props) => render(
  <ThemeProvider theme={themes.light}>
    <QueryResult headers={{}} {...props} />
  </ThemeProvider>
);

const warningProps = () => LargeResponseWarning.mock.calls.at(-1)[0];

describe('QueryResult large response warning', () => {
  beforeEach(() => LargeResponseWarning.mockClear());

  it('lets a body passed in as props be viewed when the item carries no response', () => {
    renderResult({ item: { uid: 'console-entry' }, data: largeBody, dataBuffer: largeBody });

    expect(warningProps().isDownloadOnly).toBe(false);
  });

  it('only offers the download when no body reached the renderer', () => {
    renderResult({ item: { uid: 'item-1', response: { size: 2 * MB, storedRequestUid: 'run-1' } }, data: null, dataBuffer: '' });

    expect(warningProps().isDownloadOnly).toBe(true);
  });

  it('only offers the download above the preview size cap', () => {
    renderResult({ item: { uid: 'item-1', response: { size: 501 * MB } }, data: largeBody, dataBuffer: largeBody });

    expect(warningProps().isDownloadOnly).toBe(true);
  });
});
