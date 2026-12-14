import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import toast from 'react-hot-toast';
import LargeResponseWarning from './index';

jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

const RESPONSE_SIZE = 20 * 1024 * 1024;

const loadedItem = {
  pathname: '/collections/demo/req.bru',
  requestSent: { url: 'https://example.com/report' },
  response: { headers: {}, data: { ok: true }, dataBuffer: Buffer.from('{"ok":true}').toString('base64') }
};

const storedItem = {
  pathname: '/collections/demo/req.bru',
  requestSent: { url: 'https://example.com/report' },
  response: { headers: {}, data: null, dataBuffer: null, size: RESPONSE_SIZE, isBodyHeldBack: true, storedIn: 'runner', storedRequestUid: 'run-1' }
};

const renderWarning = (props) => render(
  <ThemeProvider theme={themes.light}>
    <LargeResponseWarning onRevealResponse={jest.fn()} {...props} />
  </ThemeProvider>
);

const button = (name) => screen.getByTestId(`large-response-${name}`);

describe('LargeResponseWarning', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue({ success: true });
    window.ipcRenderer = { invoke };
  });

  afterEach(() => {
    delete window.ipcRenderer;
    jest.clearAllMocks();
  });

  it('lets a renderable response be viewed, copied and downloaded', () => {
    renderWarning({ item: loadedItem, responseSize: RESPONSE_SIZE });

    expect(button('view')).toBeEnabled();
    expect(button('copy')).toBeEnabled();
    expect(button('download')).toBeEnabled();
  });

  it('only offers the download above the preview size cap, even when the body is loaded', () => {
    renderWarning({ item: loadedItem, responseSize: 501 * 1024 * 1024 });

    expect(button('view')).toBeDisabled();
    expect(button('download')).toBeEnabled();
  });

  it('only offers the download when main held the body back', () => {
    renderWarning({ item: storedItem, responseSize: RESPONSE_SIZE });

    expect(button('view')).toBeDisabled();
    expect(button('copy')).toBeDisabled();
    expect(button('download')).toBeEnabled();
  });

  it('downloads a body kept in main by passing the response to the save handler', async () => {
    renderWarning({ item: storedItem, responseSize: RESPONSE_SIZE });

    fireEvent.click(button('download'));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Response downloaded to file'));
    expect(invoke).toHaveBeenCalledWith(
      'renderer:save-response-to-file',
      storedItem.response,
      storedItem.requestSent.url,
      storedItem.pathname
    );
  });

  it('cannot download a response with neither a body nor a stored copy', () => {
    renderWarning({ item: { ...storedItem, response: { ...storedItem.response, storedRequestUid: undefined } }, responseSize: RESPONSE_SIZE });

    expect(button('download')).toBeDisabled();
  });

  it('surfaces a save failure from main', async () => {
    invoke.mockRejectedValue({ error: { message: 'disk full' } });
    renderWarning({ item: storedItem, responseSize: RESPONSE_SIZE });

    fireEvent.click(button('download'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('disk full'));
  });
});
