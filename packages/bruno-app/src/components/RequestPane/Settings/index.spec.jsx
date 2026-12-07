import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';

global.React = React;

const mockDispatch = jest.fn();

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector) => selector({
    app: {
      preferences: {
        request: {
          timeout: 0
        }
      }
    }
  })
}));

jest.mock('providers/Theme', () => ({
  useTheme: () => ({
    theme: {
      primary: { solid: '#546de5' },
      background: { surface2: '#333333' }
    }
  })
}));

jest.mock('./Tags/index', () => () => <div data-testid="mock-tags" />);
jest.mock('components/InheritableSettingsInput', () => () => <div data-testid="mock-timeout" />);
jest.mock('providers/ReduxStore/slices/tabs', () => ({
  setTabAppPreview: jest.fn(),
  addTab: jest.fn()
}));
jest.mock('providers/ReduxStore/slices/app', () => ({
  updateActivePreferencesTab: jest.fn()
}));
jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  saveRequest: jest.fn(),
  sendRequest: jest.fn()
}));

import Settings from './index';

const theme = {
  font: { size: { base: '0.8125rem', sm: '0.75rem', xs: '0.6875rem' } },
  text: '#343434',
  textLink: '#1663bb',
  border: { radius: { sm: '4px' } },
  input: { border: '#ccc', bg: '#fff', focusBorder: '#888' },
  colors: { text: { muted: '#838383' } }
};

const collection = { uid: 'col-1' };

const renderSettings = (item) =>
  render(
    <ThemeProvider theme={theme}>
      <Settings item={item} collection={collection} />
    </ThemeProvider>
  );

describe('RequestPane Settings — File Content-Type Charset toggle', () => {
  beforeEach(() => {
    mockDispatch.mockClear();
  });

  it('renders checked by default for http-request and dispatches false when toggled off', () => {
    renderSettings({
      uid: 'req-1',
      type: 'http-request',
      settings: { encodeUrl: false }
    });

    const toggle = screen.getByTestId('file-content-type-charset-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'collections/updateItemSettings',
        payload: expect.objectContaining({
          collectionUid: 'col-1',
          itemUid: 'req-1',
          settings: expect.objectContaining({
            fileContentTypeCharset: false
          })
        })
      })
    );
  });

  it('dispatches true when toggled back on from false', () => {
    renderSettings({
      uid: 'req-1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: false }
    });

    const toggle = screen.getByTestId('file-content-type-charset-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'collections/updateItemSettings',
        payload: expect.objectContaining({
          settings: expect.objectContaining({
            fileContentTypeCharset: true
          })
        })
      })
    );
  });

  it('normalizes nullable fileContentTypeCharset to checked and dispatches false when toggled', () => {
    renderSettings({
      uid: 'req-1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: null }
    });

    const toggle = screen.getByTestId('file-content-type-charset-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'collections/updateItemSettings',
        payload: expect.objectContaining({
          settings: expect.objectContaining({
            fileContentTypeCharset: false
          })
        })
      })
    );
  });

  it('does not render for graphql-request items', () => {
    renderSettings({
      uid: 'gql-1',
      type: 'graphql-request',
      settings: { encodeUrl: false }
    });

    expect(screen.queryByTestId('file-content-type-charset-toggle')).not.toBeInTheDocument();
  });
});
