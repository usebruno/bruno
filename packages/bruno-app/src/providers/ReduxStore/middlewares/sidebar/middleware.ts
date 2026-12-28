import { createListenerMiddleware } from '@reduxjs/toolkit';
import { setSidebarWidth, toggleSidebarCollapse, type SidebarState } from 'providers/ReduxStore/slices/sidebar';
import { setLocalStorageValue, SIDEBAR_WIDTH_KEY, SIDEBAR_COLLAPSED_KEY } from 'utils/common/localStorage';

type SidebarRootState = {
  sidebar: SidebarState;
};

export const sidebarMiddleware = createListenerMiddleware();

sidebarMiddleware.startListening({
  actionCreator: setSidebarWidth,
  effect: (action) => {
    setLocalStorageValue(SIDEBAR_WIDTH_KEY, action.payload);
  }
});

sidebarMiddleware.startListening({
  actionCreator: toggleSidebarCollapse,
  effect: (_action, listenerApi) => {
    const { sidebar } = listenerApi.getState() as SidebarRootState;
    setLocalStorageValue(SIDEBAR_COLLAPSED_KEY, sidebar.collapsed);
  }
});
