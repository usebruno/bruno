import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { useDispatch } from 'react-redux';
import { ThemeProvider } from 'styled-components';
import QueryUrl from './index';
import { getRequestFromCurlCommand } from 'utils/curl';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn()
}));

jest.mock('utils/curl', () => ({
  getRequestFromCurlCommand: jest.fn()
}));

jest.mock('components/SingleLineEditor', () => {
  const MockReact = jest.requireActual('react');
  const MockEditor = MockReact.forwardRef((props, ref) => {
    // expose the editor API shape the paste handler reaches into
    ref.current = { editor: { setCursor: jest.fn() } };
    const { onChange, value, onPaste } = props;
    return <input
      data-testid="url-editor"
      value={value}
      onChange={(e) => onChange && onChange(e.target.value)}
      onPaste={onPaste}
      readOnly />;
  });
  return MockEditor;
});

jest.mock('./HttpMethodSelector', () => () => <div data-testid="method-selector" />);
jest.mock('components/RequestPane/SendButton', () => () => <div data-testid="send-button" />);
jest.mock('components/ToolHint', () => () => <div />);
jest.mock('components/Sidebar/Collections/Collection/CollectionItem/GenerateCodeItem/index', () => () => <div />);
jest.mock('./StyledWrapper', () => ({ children }) => <div>{children}</div>);
jest.mock('utils/common/platform', () => ({ isMacOS: () => false }));
jest.mock('providers/Theme', () => ({
  useTheme: () => ({ theme: globalThis.__specTheme, storedTheme: 'dark' })
}));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  saveRequest: jest.fn(),
  cancelRequest: jest.fn()
}));

// The component reads deeply nested theme paths; an auto-vivifying stub
// returns an object at every access.
globalThis.__specTheme = new Proxy({}, {
  get(target, prop) {
    if (prop === Symbol.toPrimitive || prop === 'toString') return () => '';
    if (typeof prop === 'symbol') return undefined;
    return globalThis.__specTheme;
  }
});
const theme = globalThis.__specTheme;

const baseItem = {
  uid: 'item-1',
  type: 'http-request',
  requestState: 'idle',
  request: {
    method: 'GET',
    url: '',
    headers: [],
    body: { mode: 'none' },
    auth: { mode: 'none' }
  }
};

const baseCollection = { uid: 'col-1' };

const renderQueryUrl = (dispatch) => {
  useDispatch.mockReturnValue(dispatch);
  return render(
    <ThemeProvider theme={theme}>
      <QueryUrl item={{ ...baseItem, isTransient: true }} collection={baseCollection} handleRun={jest.fn()} />
    </ThemeProvider>
  );
};

describe('QueryUrl cURL paste (#10345)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('disables URL encoding for the already-encoded imported URL', () => {
    const dispatch = jest.fn((action) => action);
    getRequestFromCurlCommand.mockReturnValue({
      url: 'https://example.com/calc?expr=1%2B1&q=salt%20%26%20pepper',
      method: 'GET',
      headers: [],
      body: { mode: 'none' },
      auth: null
    });

    const { getByTestId } = renderQueryUrl(dispatch);
    fireEvent.paste(getByTestId('url-editor'), {
      clipboardData: { getData: () => 'curl -G --data-urlencode "expr=1+1" https://example.com/calc' }
    });

    const settingsActions = dispatch.mock.calls
      .map(([action]) => action)
      .filter((action) => action?.type?.includes('updateItemSettings') || action?.payload?.settings?.encodeUrl !== undefined
        || (action && typeof action === 'object' && action.settings?.encodeUrl === false));

    // The exact action shape is produced by the collections slice; assert the
    // paste flow asked for encodeUrl: false on this item.
    const applied = dispatch.mock.calls.some(([action]) =>
      action && action.payload && action.payload.settings && action.payload.settings.encodeUrl === false
      && action.payload.itemUid === 'item-1');
    expect(applied).toBe(true);
    expect(getRequestFromCurlCommand).toHaveBeenCalled();
  });
});
