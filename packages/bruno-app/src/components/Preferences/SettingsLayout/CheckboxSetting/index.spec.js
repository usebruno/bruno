import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import appReducer, { setPreferencesFocusSetting } from 'providers/ReduxStore/slices/app';
import CheckboxSetting from './index';

const renderSettings = ({ preferencesFocusSetting = null } = {}) => {
  const store = configureStore({
    reducer: { app: appReducer },
    preloadedState: { app: { preferences: {}, preferencesFocusSetting } }
  });

  render(
    <Provider store={store}>
      <ThemeProvider>
        <CheckboxSetting id="storeCookies" label="Store Cookies automatically" checked={false} onChange={() => {}} />
        <CheckboxSetting id="oauth2.useSystemBrowser" label="Use System Browser" checked={false} onChange={() => {}} />
      </ThemeProvider>
    </Provider>
  );

  return store;
};

const settingRow = (label) => screen.getByLabelText(label).closest('.setting-checkbox');

describe('CheckboxSetting focus request', () => {
  let scrollIntoView;

  beforeEach(() => {
    scrollIntoView = jest.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    delete Element.prototype.scrollIntoView;
  });

  it('scrolls to and focuses the targeted setting on mount, then clears the request', () => {
    const store = renderSettings({
      preferencesFocusSetting: { settingId: 'oauth2.useSystemBrowser', requestedAt: 1 }
    });

    const row = settingRow('Use System Browser');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(row);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    expect(screen.getByLabelText('Use System Browser')).toHaveFocus();
    expect(row).toHaveClass('setting-focus-flash');
    expect(settingRow('Store Cookies automatically')).not.toHaveClass('setting-focus-flash');
    expect(store.getState().app.preferencesFocusSetting).toBeNull();
  });

  it('removes the flash once the animation has played', () => {
    jest.useFakeTimers();
    try {
      renderSettings({
        preferencesFocusSetting: { settingId: 'oauth2.useSystemBrowser', requestedAt: 1 }
      });

      expect(settingRow('Use System Browser')).toHaveClass('setting-focus-flash');

      act(() => {
        jest.advanceTimersByTime(2500);
      });

      expect(settingRow('Use System Browser')).not.toHaveClass('setting-focus-flash');
    } finally {
      jest.useRealTimers();
    }
  });

  it('scrolls to the setting again when a new request arrives while Preferences is already open', () => {
    const store = renderSettings();

    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(setPreferencesFocusSetting({ settingId: 'oauth2.useSystemBrowser', requestedAt: 1 }));
    });
    act(() => {
      store.dispatch(setPreferencesFocusSetting({ settingId: 'oauth2.useSystemBrowser', requestedAt: 2 }));
    });

    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    expect(scrollIntoView.mock.contexts[1]).toBe(settingRow('Use System Browser'));
    expect(store.getState().app.preferencesFocusSetting).toBeNull();
  });
});
