import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import LargeResponseWarning from '../LargeResponseWarning';
import QueryResult from './index';

jest.mock('../LargeResponseWarning', () => jest.fn(() => null));
jest.mock('./QueryResultPreview', () => () => null);
jest.mock('./QueryResultFilter', () => () => null);
jest.mock('providers/Theme/index', () => ({ useTheme: () => ({ displayedTheme: 'light' }) }));
jest.mock('react-redux', () => ({
  useSelector: (selector) => selector({ app: { preferences: { response: { maxPreviewSizeMB: 1 } } } }),
  useDispatch: () => () => {}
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

describe('QueryResult client certificate errors', () => {
  it('renders friendly guidance and keeps the raw TLS error', () => {
    const rawError = 'error:0A00045C:SSL routines:ssl3_read_bytes:tlsv13 alert certificate required:SSL alert number 116';
    renderResult({
      item: { uid: 'item-1', request: { url: 'https://api.example.com/users' }, response: { error: rawError } },
      collection: { uid: 'col-1' },
      error: rawError,
      data: null,
      dataBuffer: '',
      headers: {}
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Client certificate required');
    expect(screen.getByRole('alert')).not.toHaveTextContent('api.example.com');
    expect(screen.getByText(rawError)).toHaveClass('error');
  });
});
