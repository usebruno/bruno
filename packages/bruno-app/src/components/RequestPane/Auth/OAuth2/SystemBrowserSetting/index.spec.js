import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import appReducer, { updatePreferences, updateActivePreferencesTab, setPreferencesFocusSetting } from 'providers/ReduxStore/slices/app';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import SystemBrowserSetting from './index';

const withSystemBrowser = (useSystemBrowser) => ({ request: { oauth2: { useSystemBrowser } } });

const renderSetting = ({ useSystemBrowser }) => {
  const store = configureStore({
    reducer: { app: appReducer },
    preloadedState: { app: { preferences: withSystemBrowser(useSystemBrowser) } }
  });
  jest.spyOn(store, 'dispatch');

  render(
    <Provider store={store}>
      <ThemeProvider>
        <SystemBrowserSetting collectionUid="collection-1" />
      </ThemeProvider>
    </Provider>
  );

  return store;
};

const checkbox = () => screen.getByRole('checkbox', { name: 'Use system browser for OAuth' });

describe('SystemBrowserSetting', () => {
  it('shows the global preference read-only and follows changes made in Preferences', async () => {
    const store = renderSetting({ useSystemBrowser: false });

    expect(checkbox()).not.toBeChecked();
    expect(checkbox()).toHaveAttribute('aria-readonly', 'true');
    expect(checkbox()).not.toBeDisabled();

    fireEvent.mouseEnter(screen.getByText('Use system browser for OAuth').parentElement);

    expect(await screen.findByText('Global setting. Change it in Preferences.')).toBeInTheDocument();

    fireEvent.click(checkbox());
    fireEvent.click(screen.getByText('Use system browser for OAuth'));

    expect(checkbox()).not.toBeChecked();
    expect(store.dispatch).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(updatePreferences(withSystemBrowser(true)));
    });

    expect(checkbox()).toBeChecked();
  });

  it('opens Preferences > General and requests focus on the system browser setting', () => {
    const store = renderSetting({ useSystemBrowser: false });

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Preferences' }));

    expect(store.dispatch).toHaveBeenCalledWith(updateActivePreferencesTab({ tab: 'general' }));
    expect(store.dispatch).toHaveBeenCalledWith(
      setPreferencesFocusSetting({ settingId: 'oauth2.useSystemBrowser', requestedAt: expect.any(Number) })
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      addTab({ type: 'preferences', uid: 'collection-1-preferences', collectionUid: 'collection-1' })
    );
  });
});
