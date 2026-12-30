import { createSlice } from '@reduxjs/toolkit';
import findLastIndex from 'lodash/findLastIndex';
import { isBarPosition } from 'utils/snapshot/tabBar';
import { buildTab } from 'utils/tabs/buildTab';
import { openTabInBar, findOpenTabFor } from 'utils/tabs/openTab';
import { closeCollectionTabsInBar, closeTabsInBar, removeCollectionFromBar } from 'utils/tabs/closeTabs';
import { getActiveTab, getTabGroupKey, getVisibleTabs, isTabBarView, TAB_BAR_VIEW } from 'utils/tabs/visible';
import { createEmptyTabBar, getAllTabBars, getTabBarForWorkspace, putTabBar, takeTabBar } from 'utils/tabs/bar';
import { setActiveWorkspace, removeWorkspace } from '../workspaces';

const COLLECTION_REMOVED_ACTION_TYPE = 'collections/removeCollection';

const insertAtSavedBarPosition = (tabs, tab) => {
  if (!isBarPosition(tab.savedBarPosition)) {
    tabs.push(tab);
    return;
  }

  const nextTabIndex = tabs.findIndex((candidate) => isBarPosition(candidate.savedBarPosition) && candidate.savedBarPosition > tab.savedBarPosition);
  if (nextTabIndex !== -1) {
    tabs.splice(nextTabIndex, 0, tab);
    return;
  }

  const previousTabIndex = findLastIndex(tabs, (candidate) => isBarPosition(candidate.savedBarPosition));
  tabs.splice(previousTabIndex === -1 ? tabs.length : previousTabIndex + 1, 0, tab);
};

const initialState = {
  ...createEmptyTabBar(),
  sidebarRevealRequest: null,
  onScreenWorkspaceUid: null,
  tabBarsOfOtherWorkspaces: {}
};

const findTab = (state, uid, workspaceUid) => getTabBarForWorkspace(state, workspaceUid)?.tabs.find((tab) => tab.uid === uid);

const updateTab = (state, payload, update) => {
  const tab = findTab(state, payload.uid, payload.workspaceUid);
  if (tab) {
    update(tab);
  }
};

const swapTabBar = (state, workspaceUid) => {
  state.tabBarsOfOtherWorkspaces = state.tabBarsOfOtherWorkspaces || {};
  const currentOwner = state.onScreenWorkspaceUid ?? null;
  if (currentOwner === workspaceUid) {
    return;
  }

  if (currentOwner !== null) {
    state.tabBarsOfOtherWorkspaces[currentOwner] = takeTabBar(state);
  }

  const incomingTabBar = state.tabBarsOfOtherWorkspaces[workspaceUid];
  delete state.tabBarsOfOtherWorkspaces[workspaceUid];
  if (incomingTabBar) {
    putTabBar(state, incomingTabBar);
  } else if (currentOwner !== null) {
    putTabBar(state, createEmptyTabBar());
  }

  state.onScreenWorkspaceUid = workspaceUid;
  state.sidebarRevealRequest = null;
};

const removeTabBarOfWorkspace = (state, workspaceUid) => {
  state.tabBarsOfOtherWorkspaces = state.tabBarsOfOtherWorkspaces || {};
  if (workspaceUid === (state.onScreenWorkspaceUid ?? null)) {
    putTabBar(state, createEmptyTabBar());
    state.onScreenWorkspaceUid = null;
    return;
  }
  delete state.tabBarsOfOtherWorkspaces[workspaceUid];
};

export const tabsSlice = createSlice({
  name: 'tabs',
  initialState,
  reducers: {
    addTab: (state, action) => {
      const { workspaceUid, ...tabPayload } = action.payload;
      const tabBar = getTabBarForWorkspace(state, workspaceUid);
      if (tabBar) {
        openTabInBar(tabBar, tabPayload);
      }
    },
    focusTab: (state, action) => {
      const { uid } = action.payload;
      if (state.tabs.some((tab) => tab.uid === uid)) {
        state.activeTabUid = uid;
      }
    },
    clearActiveTab: (state) => {
      state.activeTabUid = null;
    },
    switchTab: (state, action) => {
      const visibleTabs = getVisibleTabs(state);
      if (!visibleTabs.length) {
        return;
      }

      const activeIndex = visibleTabs.findIndex((tab) => tab.uid === state.activeTabUid);
      const step = action.payload.direction === 'pageup' ? -1 : 1;
      const nextIndex = activeIndex === -1 ? 0 : (activeIndex + step + visibleTabs.length) % visibleTabs.length;
      state.activeTabUid = visibleTabs[nextIndex].uid;
    },
    setTabBarView: (state, action) => {
      const { view, focusTabUid } = action.payload;
      if (!isTabBarView(view)) {
        return;
      }

      state.tabBarView = view;
      if (focusTabUid && state.tabs.some((tab) => tab.uid === focusTabUid)) {
        state.activeTabUid = focusTabUid;
      }
    },
    updateRequestPaneTabWidth: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.requestPaneWidth = action.payload.requestPaneWidth;
      });
    },
    updateRequestPaneTabHeight: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.requestPaneHeight = action.payload.requestPaneHeight;
      });
    },
    updateApiSpecTabLeftPaneWidth: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.apiSpecLeftPaneWidth = action.payload.apiSpecLeftPaneWidth;
      });
    },
    updateRequestPaneTab: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.requestPaneTab = action.payload.requestPaneTab;
      });
    },
    updateResponsePaneTab: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responsePaneTab = action.payload.responsePaneTab;
      });
    },
    updateTabMeta: (state, action) => {
      const { tabName, responseName } = action.payload;
      updateTab(state, action.payload, (tab) => {
        if (tabName !== undefined) {
          tab.tabName = tabName;
        }
        if (responseName !== undefined) {
          tab.responseName = responseName;
        }
      });
    },
    updateResponseFormat: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responseFormat = action.payload.responseFormat;
      });
    },
    updateResponseViewTab: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responseViewTab = action.payload.responseViewTab;
      });
    },
    updateResponseFilter: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responseFilter = action.payload.responseFilter;
      });
    },
    updateResponseFilterExpanded: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responseFilterExpanded = action.payload.responseFilterExpanded;
      });
    },
    updateDocsEditing: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.docsEditing = action.payload.docsEditing;
      });
    },
    updateDocsMarkdownMode: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.docsMarkdownMode = action.payload.docsMarkdownMode;
      });
    },
    updateGqlDocsOpen: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.gqlDocsOpen = action.payload.gqlDocsOpen;
      });
    },
    updateTableColumnWidths: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.tableColumnWidths = { ...tab.tableColumnWidths, [action.payload.tableId]: action.payload.widths };
      });
    },
    updateScriptPaneTab: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.scriptPaneTab = action.payload.scriptPaneTab;
      });
    },
    setFocusErrorLine: (state, action) => {
      const { scriptPhase, line, requestedAt } = action.payload;
      updateTab(state, action.payload, (tab) => {
        tab.focusErrorLine = { scriptPhase, line, requestedAt };
      });
    },
    clearFocusErrorLine: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.focusErrorLine = null;
      });
    },
    setFocusTableRow: (state, action) => {
      const { tableId, rowUid, rowName, requestedAt } = action.payload;
      updateTab(state, action.payload, (tab) => {
        tab.focusTableRow = { tableId, rowUid, rowName, requestedAt };
      });
    },
    setSidebarRevealRequest: (state, action) => {
      state.sidebarRevealRequest = action.payload;
    },
    clearFocusTableRow: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.focusTableRow = null;
      });
    },
    updateQueryBuilderOpen: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.queryBuilderOpen = action.payload.queryBuilderOpen;
      });
    },
    updateQueryBuilderWidth: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.queryBuilderWidth = action.payload.queryBuilderWidth;
      });
    },
    updateVariablesPaneOpen: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.variablesPaneOpen = action.payload.variablesPaneOpen;
      });
    },
    updateVariablesPaneHeight: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.variablesPaneHeight = action.payload.variablesPaneHeight;
      });
    },
    closeTabs: (state, action) => {
      const { tabUids = [], reopenable, workspaceUid } = action.payload;
      const tabBar = getTabBarForWorkspace(state, workspaceUid);
      if (tabBar) {
        closeTabsInBar(tabBar, tabUids, { reopenable: reopenable !== false });
      }
    },
    closeAllCollectionTabs: (state, action) => {
      const { collectionUid, workspaceUid, keepUids } = action.payload;
      const tabBar = getTabBarForWorkspace(state, workspaceUid);
      if (tabBar) {
        closeCollectionTabsInBar(tabBar, collectionUid, { keepTabUids: keepUids });
      }
    },
    makeTabPermanent: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.preview = false;
      });
    },
    setExampleEditMode: (state, action) => {
      const { editMode } = action.payload;
      updateTab(state, action.payload, (tab) => {
        if (editMode) {
          tab.openInEditMode = true;
        } else {
          delete tab.openInEditMode;
        }
      });
    },
    clearExampleEditModesForItems: (state, action) => {
      const itemUids = new Set(action.payload.itemUids);
      getAllTabBars(state).forEach((tabBar) => {
        tabBar.tabs.forEach((tab) => {
          if (tab.openInEditMode && itemUids.has(tab.itemUid)) {
            delete tab.openInEditMode;
          }
        });
      });
    },
    collapseRequestPane: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.requestPaneCollapsed = true;
        tab.responsePaneCollapsed = false;
        tab.requestPaneWidthBeforeCollapse = tab.requestPaneWidth;
        tab.requestPaneHeightBeforeCollapse = tab.requestPaneHeight;
      });
    },
    collapseResponsePane: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responsePaneCollapsed = true;
        tab.requestPaneCollapsed = false;
      });
    },
    expandRequestPane: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.requestPaneCollapsed = false;
        if (tab.requestPaneWidthBeforeCollapse != null) {
          tab.requestPaneWidth = tab.requestPaneWidthBeforeCollapse;
        }
        if (tab.requestPaneHeightBeforeCollapse != null) {
          tab.requestPaneHeight = tab.requestPaneHeightBeforeCollapse;
        }
        tab.requestPaneWidthBeforeCollapse = null;
        tab.requestPaneHeightBeforeCollapse = null;
      });
    },
    expandResponsePane: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.responsePaneCollapsed = false;
      });
    },
    reorderTabs: (state, action) => {
      const { direction, sourceUid, targetUid } = action.payload;
      const tabs = state.tabs;

      let sourceIndex;
      let targetIndex;
      if (direction) {
        sourceIndex = tabs.findIndex((tab) => tab.uid === state.activeTabUid);
        if (sourceIndex < 0) {
          return;
        }
        targetIndex = sourceIndex + (direction === -1 ? -1 : 1);
      } else {
        const visibleTabUids = new Set(getVisibleTabs(state).map((tab) => tab.uid));
        if (!visibleTabUids.has(sourceUid) || !visibleTabUids.has(targetUid)) {
          return;
        }
        sourceIndex = tabs.findIndex((tab) => tab.uid === sourceUid);
        targetIndex = tabs.findIndex((tab) => tab.uid === targetUid);
      }

      if (sourceIndex < 0 || sourceIndex === targetIndex || targetIndex < 0 || targetIndex >= tabs.length) {
        return;
      }

      const [movedTab] = tabs.splice(sourceIndex, 1);
      tabs.splice(targetIndex, 0, movedTab);
    },
    syncTabUid: (state, action) => {
      const { oldUid, newUid } = action.payload;
      const tab = state.tabs.find((candidate) => candidate.uid === oldUid);
      if (!tab) {
        return;
      }

      tab.uid = newUid;
      if (tab.type === 'folder-settings') {
        tab.folderUid = newUid;
      }
      if (state.activeTabUid === oldUid) {
        state.activeTabUid = newUid;
      }
    },
    restoreTabBar: (state, action) => {
      const { tabs: savedTabs, activeTabUid, collectionUidsWithRestoredTabs = [], tabBarView } = action.payload;
      const tabsOpenedBeforeRestore = state.tabs;
      const barHasPreview = tabsOpenedBeforeRestore.some((tab) => tab.preview);
      const restoredTabs = [];
      savedTabs.forEach((savedTab) => {
        if (findOpenTabFor(tabsOpenedBeforeRestore, savedTab) || findOpenTabFor(restoredTabs, savedTab)) {
          return;
        }
        restoredTabs.push(barHasPreview && savedTab.preview ? { ...savedTab, preview: false } : savedTab);
      });

      state.tabs = [...restoredTabs, ...tabsOpenedBeforeRestore];
      if (!state.tabs.some((tab) => tab.uid === state.activeTabUid)) {
        state.activeTabUid = state.tabs.some((tab) => tab.uid === activeTabUid) ? activeTabUid : null;
      }
      state.collectionUidsWithRestoredTabs = [...new Set([...(state.collectionUidsWithRestoredTabs || []), ...collectionUidsWithRestoredTabs])];
      if (isTabBarView(tabBarView)) {
        state.tabBarView = tabBarView;
      }
      state.hasRestoredSavedTabs = true;
    },
    mergeSavedTabs: (state, action) => {
      const { collectionUid, tabs: savedTabs, activeTabUid } = action.payload;
      state.collectionUidsWithRestoredTabs = state.collectionUidsWithRestoredTabs || [];
      if (state.collectionUidsWithRestoredTabs.includes(collectionUid)) {
        return;
      }
      state.collectionUidsWithRestoredTabs.push(collectionUid);

      const barHasPreview = state.tabs.some((tab) => tab.preview);
      savedTabs.forEach((savedTab) => {
        if (findOpenTabFor(state.tabs, savedTab)) {
          return;
        }
        insertAtSavedBarPosition(state.tabs, barHasPreview && savedTab.preview ? { ...savedTab, preview: false } : savedTab);
      });

      if (activeTabUid && state.tabs.some((tab) => tab.uid === activeTabUid)) {
        state.activeTabUid = activeTabUid;
      }
    },
    updateTabState: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.tabState = { ...tab.tabState, ...action.payload.tabState };
      });
    },
    setTabAppPreview: (state, action) => {
      updateTab(state, action.payload, (tab) => {
        tab.appPreview = action.payload.appPreview;
      });
    },
    reopenLastClosedTab: (state) => {
      const closedTabs = state.recentlyClosedTabs || [];
      const activeTab = getActiveTab(state);
      const reopensWithinCollection = state.tabBarView === TAB_BAR_VIEW.BY_COLLECTION && activeTab;
      const closedTabIndex = reopensWithinCollection
        ? findLastIndex(closedTabs, (tab) => getTabGroupKey(tab) === getTabGroupKey(activeTab))
        : closedTabs.length - 1;
      if (closedTabIndex === -1) {
        return;
      }

      const [closedTab] = closedTabs.splice(closedTabIndex, 1);
      const alreadyOpenTab = findOpenTabFor(state.tabs, closedTab);
      if (alreadyOpenTab) {
        state.activeTabUid = alreadyOpenTab.uid;
        return;
      }

      const reopenedTab = buildTab({ ...closedTab, preview: false });
      state.tabs.push(reopenedTab);
      state.activeTabUid = reopenedTab.uid;
    },
    removeRecentlyClosedTabs: (state, action) => {
      const tabUids = new Set(action.payload.tabUids);
      getAllTabBars(state).forEach((tabBar) => {
        tabBar.recentlyClosedTabs = (tabBar.recentlyClosedTabs || []).filter((tab) => !tabUids.has(tab.uid));
      });
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(setActiveWorkspace, (state, action) => swapTabBar(state, action.payload))
      .addCase(removeWorkspace, (state, action) => removeTabBarOfWorkspace(state, action.payload))
      .addMatcher((action) => action.type === COLLECTION_REMOVED_ACTION_TYPE, (state, action) => {
        getAllTabBars(state).forEach((tabBar) => removeCollectionFromBar(tabBar, action.payload.collectionUid));
      });
  }
});

export const didActiveTabChange = (currentState, previousState) => (
  currentState.tabs.activeTabUid !== previousState.tabs.activeTabUid
  || currentState.tabs.onScreenWorkspaceUid !== previousState.tabs.onScreenWorkspaceUid
);

export const {
  addTab,
  focusTab,
  clearActiveTab,
  switchTab,
  setTabBarView,
  updateRequestPaneTabWidth,
  updateRequestPaneTabHeight,
  updateApiSpecTabLeftPaneWidth,
  updateRequestPaneTab,
  updateResponsePaneTab,
  updateTabMeta,
  updateResponseFormat,
  updateResponseViewTab,
  updateResponseFilter,
  updateResponseFilterExpanded,
  updateDocsEditing,
  updateDocsMarkdownMode,
  updateGqlDocsOpen,
  updateTableColumnWidths,
  updateScriptPaneTab,
  setFocusErrorLine,
  clearFocusErrorLine,
  setFocusTableRow,
  clearFocusTableRow,
  setSidebarRevealRequest,
  closeTabs,
  closeAllCollectionTabs,
  makeTabPermanent,
  setExampleEditMode,
  clearExampleEditModesForItems,
  collapseRequestPane,
  collapseResponsePane,
  expandRequestPane,
  expandResponsePane,
  reorderTabs,
  syncTabUid,
  restoreTabBar,
  mergeSavedTabs,
  updateTabState,
  setTabAppPreview,
  reopenLastClosedTab,
  removeRecentlyClosedTabs,
  updateQueryBuilderOpen,
  updateQueryBuilderWidth,
  updateVariablesPaneOpen,
  updateVariablesPaneHeight
} = tabsSlice.actions;

export default tabsSlice.reducer;
