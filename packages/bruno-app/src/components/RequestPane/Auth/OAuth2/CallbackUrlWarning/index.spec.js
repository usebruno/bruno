import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import appReducer from 'providers/ReduxStore/slices/app';
import CallbackUrlWarning, { DEFAULT_CALLBACK_URL } from './index';

const CUSTOM_CALLBACK_URL = 'http://localhost:3000/oauth/callback';
const TITLE = 'This callback URL needs additional setup';

const collection = { uid: 'collection-1', items: [] };

const renderWarning = ({ callbackUrl, useSystemBrowser = true, readOnly = false }) => {
  const store = configureStore({
    reducer: { app: appReducer },
    preloadedState: { app: { preferences: { request: { oauth2: { useSystemBrowser } } } } }
  });
  const onUseDefault = jest.fn();

  render(
    <Provider store={store}>
      <ThemeProvider>
        <CallbackUrlWarning
          callbackUrl={callbackUrl}
          collection={collection}
          item={{ uid: 'item-1' }}
          readOnly={readOnly}
          onUseDefault={onUseDefault}
        />
      </ThemeProvider>
    </Provider>
  );

  return { onUseDefault };
};

const warningIcon = () => screen.queryByTestId('oauth2-callback-url-warning');

describe('CallbackUrlWarning', () => {
  beforeEach(() => {
    window.ipcRenderer = { send: jest.fn(), openExternal: jest.fn() };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('shows no icon and no message for the default callback URL', () => {
    renderWarning({ callbackUrl: DEFAULT_CALLBACK_URL });

    expect(warningIcon()).not.toBeInTheDocument();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('shows the icon with the popover open for an empty callback URL', () => {
    renderWarning({ callbackUrl: '' });

    expect(warningIcon()).toBeInTheDocument();
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('shows nothing for a custom callback URL when the system browser is off', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL, useSystemBrowser: false });

    expect(warningIcon()).not.toBeInTheDocument();
  });

  it('shows the icon with the popover open for a custom callback URL', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL });

    expect(warningIcon()).toBeInTheDocument();
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('keeps the icon after the popover is closed and reopens it on click', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL });

    fireEvent.click(screen.getByTestId('oauth2-callback-url-warning-close'));

    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(warningIcon()).toBeInTheDocument();

    fireEvent.click(warningIcon());

    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('reopens the closed popover on hover', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL });

    fireEvent.click(screen.getByTestId('oauth2-callback-url-warning-close'));
    fireEvent.mouseEnter(warningIcon());

    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('opens the setup guide in the system browser', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL });

    fireEvent.click(screen.getByRole('button', { name: 'Setup guide' }));

    expect(window.ipcRenderer.openExternal).toHaveBeenCalledWith('https://docs.usebruno.com/auth/oauth2-2.0/system-browser');
  });

  it('resets to the default callback URL', () => {
    const { onUseDefault } = renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL });

    fireEvent.click(screen.getByRole('button', { name: 'Use default callback URL' }));

    expect(onUseDefault).toHaveBeenCalledWith(DEFAULT_CALLBACK_URL);
  });

  it('does not offer the reset when the request is read-only', () => {
    renderWarning({ callbackUrl: CUSTOM_CALLBACK_URL, readOnly: true });

    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use default callback URL' })).not.toBeInTheDocument();
  });
});
