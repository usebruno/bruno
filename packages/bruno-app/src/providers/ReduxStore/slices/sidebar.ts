import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { DEFAULT_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_COLLAPSED } from 'utils/common/constants';
import { getLocalStorageValue, SIDEBAR_WIDTH_KEY, SIDEBAR_COLLAPSED_KEY } from 'utils/common/localStorage';

export type SidebarState = {
  width: number;
  collapsed: boolean;
  searchOpen: boolean;
};

const readStoredSidebarState = (): SidebarState => ({
  width: getLocalStorageValue(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH, (value: string) => {
    const width = parseInt(value, 10);
    return Number.isFinite(width) ? width : DEFAULT_SIDEBAR_WIDTH;
  }),
  collapsed: getLocalStorageValue(SIDEBAR_COLLAPSED_KEY, DEFAULT_SIDEBAR_COLLAPSED, (value: string) => value === 'true'),
  searchOpen: false
});

const sidebarSlice = createSlice({
  name: 'sidebar',
  initialState: readStoredSidebarState,
  reducers: {
    setSidebarWidth: (state: SidebarState, action: PayloadAction<number>) => {
      state.width = action.payload;
    },
    toggleSidebarCollapse: (state: SidebarState) => {
      state.collapsed = !state.collapsed;
    },
    toggleSidebarSearch: (state: SidebarState) => {
      state.searchOpen = !state.searchOpen;
    }
  }
});

export const { setSidebarWidth, toggleSidebarCollapse, toggleSidebarSearch } = sidebarSlice.actions;

export default sidebarSlice.reducer;
