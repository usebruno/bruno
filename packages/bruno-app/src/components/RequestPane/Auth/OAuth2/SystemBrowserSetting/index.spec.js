import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import appReducer, { updatePreferences, updateActivePreferencesTab, setPreferencesFocusSetting } from 'providers/ReduxStore/slices/app';
import tabsReducer from 'providers/ReduxStore/slices/tabs';
import workspacesReducer from 'providers/ReduxStore/slices/workspaces';
import SystemBrowserSetting from './index';

const withSystemBrowser = (useSystemBrowser) => ({ request: { oauth2: { useSystemBrowser } } });

const renderSetting = ({ useSystemBrowser }) => {
  const store = configureStore({
    reducer: { app: appReducer, tabs: tabsReducer, workspaces: workspacesReducer },
    preloadedState: {
      app: { preferences: withSystemBrowser(useSystemBrowser) },
      workspaces: { activeWorkspaceUid: 'ws-1', workspaces: [{ uid: 'ws-1', scratchCollectionUid: 'scratch-1' }] }
    }
  });
  jest.spyOn(store, 'dispatch');

  render(
    <Provider store={store}>
      <ThemeProvider>
        <SystemBrowserSetting />
      </ThemeProvider>
    </Provider>
  );

  return store;
};

const checkbox = () => screen.getByRole('checkbox', { name: 'Use system browser for OAuth' });

describe('SystemBrowserSetting', () => {
  it('shows the global preference disabled and follows changes made in Preferences', async () => {
    const store = renderSetting({ useSystemBrowser: false });

    expect(checkbox()).not.toBeChecked();
    expect(checkbox()).toBeDisabled();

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
    expect(store.getState().tabs.activeTabUid).toBe('scratch-1-preferences');
    expect(store.getState().tabs.tabs).toEqual([
      expect.objectContaining({ uid: 'scratch-1-preferences', type: 'preferences', collectionUid: 'scratch-1' })
    ]);
  });
});
