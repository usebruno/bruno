import { createSlice } from '@reduxjs/toolkit';
import filter from 'lodash/filter';
import find from 'lodash/find';
import last from 'lodash/last';
import { uuid } from 'utils/common';
import { isActiveTab as checkIsActiveTab, deserializeTab } from 'utils/snapshot';
import { API_SPEC_TAB_TYPE, isApiSpecTabForPathname } from 'utils/api-specs';
import { normalizeMockTabType } from 'utils/mock-server/mock-tab-type';

// todo: errors should be tracked in each slice and displayed as toasts

const MAX_RECENTLY_CLOSED_TABS = 50;

const ensureTabUid = (tab) => {
  if (!tab.uid) {
    tab.uid = uuid();
  }
  return tab.uid;
};

const initialState = {
  tabs: [],
  activeTabUid: null,
  recentlyUsedTabUids: [],
  recentTabCycle: null,
  recentlyClosedTabs: [], // LIFO stack of closed tabs, grouped by collection
  sidebarRevealRequest: null
};

const updateTabVisitHistory = (state) => {
  state.recentTabCycle = null;
  const openTabUids = new Set(state.tabs.map((tab) => tab.uid));
  const history = (state.recentlyUsedTabUids || []).filter((uid) => openTabUids.has(uid));
  const activeUid = state.activeTabUid;
  state.recentlyUsedTabUids = activeUid && openTabUids.has(activeUid)
    ? [activeUid, ...history.filter((uid) => uid !== activeUid)]
    : history;
};

const findMockServerTab = (tabs, mockServerUid) => find(tabs, (tab) => (
  normalizeMockTabType(tab.type) === 'mock-server' && tab.mockServerUid === mockServerUid
));

const findApiSpecTab = (tabs, collectionUid, apiSpecPathname) => find(tabs, (tab) => (
  tab.collectionUid === collectionUid && isApiSpecTabForPathname(tab, apiSpecPathname)
));

const tabTypeAlreadyExists = (tabs, collectionUid, type) => {
  return find(tabs, (tab) => tab.collectionUid === collectionUid && tab.type === type);
};

const findTabByPathname = (tabs, { collectionUid, pathname, type, exampleName, exampleIndex }) => {
  if (!pathname || !collectionUid || !type) {
    return null;
  }

  return find(tabs, (tab) => {
    if (tab.collectionUid !== collectionUid) {
      return false;
    }

    if (tab.pathname !== pathname || tab.type !== type) {
      return false;
    }

    if (type === 'response-example') {
      if (typeof exampleIndex === 'number' && exampleIndex >= 0 && typeof tab.exampleIndex === 'number' && tab.exampleIndex >= 0) {
        return tab.exampleIndex === exampleIndex;
      }

      return tab.exampleName === exampleName;
    }

    return true;
  });
};

export const tabsSlice = createSlice({
  name: 'tabs',
  initialState,
  reducers: {
    addTab: (state, action) => {
      const {
        uid,
        collectionUid,
        type,
        requestPaneTab,
        preview,
        exampleUid,
        itemUid,
        pathname,
        exampleName,
        exampleIndex,
        isTransient,
        mockServerUid,
        apiSpecPathname,
        tabName,
        responseName,
        openInEditMode,
        name
      } = action.payload;

      const nonReplaceableTabTypes = [
        'collection-runner',
        'environment-settings',
        'global-environment-settings',
        'preferences',
        'workspaceOverview',
        'workspaceEnvironments',
        'openapi-sync',
        'openapi-spec',
        'changelog',
        'mock-server',
        API_SPEC_TAB_TYPE
      ];

      const existingTab = find(state.tabs, (tab) => tab.uid === uid);
      if (existingTab) {
        state.activeTabUid = ensureTabUid(existingTab);
        updateTabVisitHistory(state);
        return;
      }

      const existingPathnameTab = findTabByPathname(state.tabs, { collectionUid, pathname, type, exampleName, exampleIndex });
      if (existingPathnameTab) {
        state.activeTabUid = ensureTabUid(existingPathnameTab);
        updateTabVisitHistory(state);
        return;
      }

      if (nonReplaceableTabTypes.includes(type)) {
        let existingTab = null;

        if (type === 'mock-server' && mockServerUid) {
          existingTab = findMockServerTab(state.tabs, mockServerUid);
          if (existingTab && existingTab.type !== 'mock-server') {
            existingTab.type = 'mock-server';
          }
        } else if (type === API_SPEC_TAB_TYPE && apiSpecPathname) {
          existingTab = findApiSpecTab(state.tabs, collectionUid, apiSpecPathname);
        } else {
          existingTab = tabTypeAlreadyExists(state.tabs, collectionUid, type);
        }

        if (existingTab) {
          state.activeTabUid = ensureTabUid(existingTab);
          updateTabVisitHistory(state);
          return;
        }
      }

      // Determine the default requestPaneTab based on request type
      let defaultRequestPaneTab = 'params';
      if (type === 'grpc-request' || type === 'ws-request') {
        defaultRequestPaneTab = 'body';
      } else if (type === 'graphql-request') {
        defaultRequestPaneTab = 'query';
      }

      const lastTab = state.tabs[state.tabs.length - 1];
      if (state.tabs.length > 0 && lastTab.preview && lastTab.collectionUid === collectionUid) {
        state.tabs[state.tabs.length - 1] = {
          uid,
          collectionUid,
          type: type || 'request',
          pathname: pathname || null,
          requestPaneWidth: null,
          requestPaneHeight: null,
          requestPaneCollapsed: false,
          responsePaneCollapsed: false,
          requestPaneWidthBeforeCollapse: null,
          requestPaneHeightBeforeCollapse: null,
          requestPaneTab: requestPaneTab || defaultRequestPaneTab,
          responsePaneTab: 'response',
          responseFormat: null,
          responseViewTab: null,
          scriptPaneTab: null,
          preview: preview !== undefined
            ? preview
            : !nonReplaceableTabTypes.includes(type),
          ...(uid ? { folderUid: uid } : {}),
          ...(exampleUid ? { exampleUid } : {}),
          ...(itemUid ? { itemUid } : {}),
          ...(exampleName ? { exampleName } : {}),
          ...(typeof exampleIndex === 'number' ? { exampleIndex } : {}),
          ...(isTransient ? { isTransient: true } : {}),
          ...(mockServerUid ? { mockServerUid } : {}),
          ...(apiSpecPathname ? { apiSpecPathname } : {}),
          ...(tabName ? { tabName } : {}),
          ...(name ? { name } : {}),
          ...(responseName ? { responseName } : {}),
          ...(openInEditMode ? { openInEditMode: true } : {})
        };

        state.activeTabUid = uid;
        updateTabVisitHistory(state);
        return;
      }

      state.tabs.push({
        uid,
        collectionUid,
        type: type || 'request',
        pathname: pathname || null,
        requestPaneWidth: null,
        requestPaneHeight: null,
        requestPaneCollapsed: false,
        responsePaneCollapsed: false,
        requestPaneWidthBeforeCollapse: null,
        requestPaneHeightBeforeCollapse: null,
        requestPaneTab: requestPaneTab || defaultRequestPaneTab,
        responsePaneTab: 'response',
        responseFormat: null,
        responseViewTab: null,
        responseFilter: null,
        responseFilterExpanded: false,
        gqlDocsOpen: false,
        tableColumnWidths: {},
        scriptPaneTab: null,
        docsEditing: false,
        docsMarkdownMode: false,
        ...(uid ? { folderUid: uid } : {}),
        preview: preview !== undefined
          ? preview
          : !nonReplaceableTabTypes.includes(type),
        ...(exampleUid ? { exampleUid } : {}),
        ...(itemUid ? { itemUid } : {}),
        ...(exampleName ? { exampleName } : {}),
        ...(typeof exampleIndex === 'number' ? { exampleIndex } : {}),
        ...(isTransient ? { isTransient: true } : {}),
        ...(mockServerUid ? { mockServerUid } : {}),
        ...(apiSpecPathname ? { apiSpecPathname } : {}),
        ...(tabName ? { tabName } : {}),
        ...(name ? { name } : {}),
        ...(responseName ? { responseName } : {}),
        ...(openInEditMode ? { openInEditMode: true } : {})
      });
      state.activeTabUid = uid;
      updateTabVisitHistory(state);
    },
    focusTab: (state, action) => {
      const { uid } = action.payload;
      const tabExists = state.tabs.some((t) => t.uid === uid);
      if (tabExists) {
        state.activeTabUid = uid;
        updateTabVisitHistory(state);
      }
    },
    clearActiveTab: (state) => {
      state.activeTabUid = null;
      state.recentTabCycle = null;
    },
    cycleRecentlyUsedTab: (state, action) => {
      const activeTab = state.tabs.find((tab) => tab.uid === state.activeTabUid);
      if (!activeTab) return;

      if (!state.recentTabCycle) {
        const collectionTabs = state.tabs.filter((tab) => tab.collectionUid === activeTab.collectionUid);
        const openUids = new Set(collectionTabs.map((tab) => tab.uid));
        // Restored, unvisited tabs follow the known visit history in tab-bar order.
        const tabUids = [...new Set([
          activeTab.uid,
          ...(state.recentlyUsedTabUids || []),
          ...openUids
        ])].filter((uid) => openUids.has(uid));
        if (tabUids.length < 2) return;
        state.recentTabCycle = { tabUids, index: 0 };
      }

      const cycle = state.recentTabCycle;
      const direction = action.payload?.reverse ? -1 : 1;
      cycle.index = (cycle.index + direction + cycle.tabUids.length) % cycle.tabUids.length;
      state.activeTabUid = cycle.tabUids[cycle.index];
    },
    finishRecentTabCycle: (state) => {
      if (state.recentTabCycle) updateTabVisitHistory(state);
    },
    switchTab: (state, action) => {
      if (!state.tabs || !state.tabs.length) {
        state.activeTabUid = null;
        return;
      }

      const direction = action.payload.direction;

      const activeTabIndex = state.tabs.findIndex((t) => t.uid === state.activeTabUid);

      let toBeActivatedTabIndex = 0;

      if (direction == 'pageup') {
        toBeActivatedTabIndex = (activeTabIndex - 1 + state.tabs.length) % state.tabs.length;
      } else if (direction == 'pagedown') {
        toBeActivatedTabIndex = (activeTabIndex + 1) % state.tabs.length;
      }

      state.activeTabUid = state.tabs[toBeActivatedTabIndex].uid;
      updateTabVisitHistory(state);
    },
    updateRequestPaneTabWidth: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.requestPaneWidth = action.payload.requestPaneWidth;
      }
    },
    updateRequestPaneTabHeight: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.requestPaneHeight = action.payload.requestPaneHeight;
      }
    },
    updateApiSpecTabLeftPaneWidth: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.apiSpecLeftPaneWidth = action.payload.apiSpecLeftPaneWidth;
      }
    },
    updateRequestPaneTab: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.requestPaneTab = action.payload.requestPaneTab;
      }
    },
    updateResponsePaneTab: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.responsePaneTab = action.payload.responsePaneTab;
      }
    },
    updateTabMeta: (state, action) => {
      const { uid, tabName, responseName } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === uid);

      if (!tab) {
        return;
      }

      if (tabName !== undefined) {
        tab.tabName = tabName;
      }

      if (responseName !== undefined) {
        tab.responseName = responseName;
      }
    },
    updateResponseFormat: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.responseFormat = action.payload.responseFormat;
      }
    },
    updateResponseViewTab: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.responseViewTab = action.payload.responseViewTab;
      }
    },
    updateResponseFilter: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.responseFilter = action.payload.responseFilter;
      }
    },
    updateResponseFilterExpanded: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.responseFilterExpanded = action.payload.responseFilterExpanded;
      }
    },
    updateDocsEditing: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.docsEditing = action.payload.docsEditing;
      }
    },
    updateDocsMarkdownMode: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.docsMarkdownMode = action.payload.docsMarkdownMode;
      }
    },
    updateGqlDocsOpen: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.gqlDocsOpen = action.payload.gqlDocsOpen;
      }
    },
    updateTableColumnWidths: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        if (!tab.tableColumnWidths) {
          tab.tableColumnWidths = {};
        }
        tab.tableColumnWidths[action.payload.tableId] = action.payload.widths;
      }
    },
    updateScriptPaneTab: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.scriptPaneTab = action.payload.scriptPaneTab;
      }
    },
    setFocusErrorLine: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.focusErrorLine = {
          scriptPhase: action.payload.scriptPhase,
          line: action.payload.line,
          requestedAt: action.payload.requestedAt
        };
      }
    },
    clearFocusErrorLine: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.focusErrorLine = null;
      }
    },
    setFocusTableRow: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.focusTableRow = {
          tableId: action.payload.tableId,
          rowUid: action.payload.rowUid,
          rowName: action.payload.rowName,
          requestedAt: action.payload.requestedAt
        };
      }
    },
    setSidebarRevealRequest: (state, action) => {
      state.sidebarRevealRequest = action.payload;
    },
    clearFocusTableRow: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.focusTableRow = null;
      }
    },
    updateQueryBuilderOpen: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.queryBuilderOpen = action.payload.queryBuilderOpen;
      }
    },
    updateQueryBuilderWidth: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.queryBuilderWidth = action.payload.queryBuilderWidth;
      }
    },
    updateVariablesPaneOpen: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.variablesPaneOpen = action.payload.variablesPaneOpen;
      }
    },
    updateVariablesPaneHeight: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);

      if (tab) {
        tab.variablesPaneHeight = action.payload.variablesPaneHeight;
      }
    },
    closeTabs: (state, action) => {
      const activeTab = find(state.tabs, (t) => t.uid === state.activeTabUid);
      const tabUids = action.payload.tabUids || [];

      // Push closed tabs onto the recently closed stack (LIFO)
      // Exclude transient requests — they have no persisted file and can't be reopened
      // reopenable: false marks tabs closed because what they showed is gone
      const closedTabs = action.payload.reopenable === false ? [] : state.tabs.filter((t) =>
        tabUids.includes(t.uid) && !t.isTransient
      );
      if (closedTabs.length > 0) {
        state.recentlyClosedTabs.push(...closedTabs);
        // Trim to max size
        if (state.recentlyClosedTabs.length > MAX_RECENTLY_CLOSED_TABS) {
          state.recentlyClosedTabs = state.recentlyClosedTabs.slice(-MAX_RECENTLY_CLOSED_TABS);
        }
      }

      state.tabs = filter(state.tabs, (t) => !tabUids.includes(t.uid));

      if (activeTab && state.tabs.length) {
        const { collectionUid } = activeTab;
        const activeTabStillExists = find(state.tabs, (t) => t.uid === state.activeTabUid);

        // if the active tab no longer exists, set the active tab to the last tab in the list
        // this implies that the active tab was closed
        if (!activeTabStillExists) {
          // load sibling tabs of the current collection
          const siblingTabs = filter(state.tabs, (t) => t.collectionUid === collectionUid);

          // if there are sibling tabs, set the active tab to the last sibling tab
          // otherwise the workspace overview if open, else no active tab (start page) —
          // never another collection's tab, which the tab bar isn't showing
          if (siblingTabs && siblingTabs.length) {
            state.activeTabUid = last(siblingTabs).uid;
          } else {
            const overviewTab = find(state.tabs, (t) => t.type === 'workspaceOverview');
            state.activeTabUid = overviewTab ? overviewTab.uid : null;
          }
        }
      }

      if (!state.tabs || !state.tabs.length) {
        state.activeTabUid = null;
      }
      updateTabVisitHistory(state);
    },
    closeAllCollectionTabs: (state, action) => {
      const { collectionUid } = action.payload;
      const prevActiveTabUid = state.activeTabUid;
      state.tabs = filter(state.tabs, (t) => t.collectionUid !== collectionUid);

      const activeTabStillExists = state.tabs.some((t) => t.uid === prevActiveTabUid);
      if (!activeTabStillExists) {
        if (state.tabs.length === 0) {
          state.activeTabUid = null;
        } else {
          const overviewTab = find(state.tabs, (t) => t.type === 'workspaceOverview');
          state.activeTabUid = overviewTab ? overviewTab.uid : null;
        }
      }
      updateTabVisitHistory(state);
    },
    makeTabPermanent: (state, action) => {
      const { uid } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === uid);
      if (tab) {
        tab.preview = false;
      } else {
        console.error('Tab not found!');
      }
    },
    // `openInEditMode` on a response-example tab is the live edit-mode state of that example.
    setExampleEditMode: (state, action) => {
      const { uid, editMode } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === uid);
      if (tab) {
        if (editMode) {
          tab.openInEditMode = true;
        } else {
          delete tab.openInEditMode;
        }
      }
    },
    clearExampleEditModesForItems: (state, action) => {
      const { itemUids } = action.payload;
      state.tabs.forEach((tab) => {
        if (tab.openInEditMode && itemUids.includes(tab.itemUid)) {
          delete tab.openInEditMode;
        }
      });
    },
    collapseRequestPane: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);
      if (tab) {
        tab.requestPaneCollapsed = true;
        tab.responsePaneCollapsed = false;
        tab.requestPaneWidthBeforeCollapse = tab.requestPaneWidth;
        tab.requestPaneHeightBeforeCollapse = tab.requestPaneHeight;
      }
    },
    collapseResponsePane: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);
      if (tab) {
        tab.responsePaneCollapsed = true;
        tab.requestPaneCollapsed = false;
      }
    },
    expandRequestPane: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);
      if (tab) {
        tab.requestPaneCollapsed = false;
        if (tab.requestPaneWidthBeforeCollapse != null) {
          tab.requestPaneWidth = tab.requestPaneWidthBeforeCollapse;
        }
        if (tab.requestPaneHeightBeforeCollapse != null) {
          tab.requestPaneHeight = tab.requestPaneHeightBeforeCollapse;
        }
        tab.requestPaneWidthBeforeCollapse = null;
        tab.requestPaneHeightBeforeCollapse = null;
      }
    },
    expandResponsePane: (state, action) => {
      const tab = find(state.tabs, (t) => t.uid === action.payload.uid);
      if (tab) {
        tab.responsePaneCollapsed = false;
      }
    },
    reorderTabs: (state, action) => {
      const { direction, sourceUid, targetUid } = action.payload;
      const tabs = state.tabs;

      let sourceIdx, targetIdx;
      if (direction) {
        sourceIdx = tabs.findIndex((t) => t.uid === state.activeTabUid);
        if (sourceIdx < 0) {
          return;
        }
        targetIdx = sourceIdx + (direction === -1 ? -1 : 1);
      } else {
        sourceIdx = tabs.findIndex((t) => t.uid === sourceUid);
        targetIdx = tabs.findIndex((t) => t.uid === targetUid);
      }

      const sourceBoundary = sourceIdx < 0;
      const targetBoundary = targetIdx < 0 || targetIdx >= tabs.length;
      if (sourceBoundary || sourceIdx === targetIdx || targetBoundary) {
        return;
      }

      const [moved] = tabs.splice(sourceIdx, 1);
      tabs.splice(targetIdx, 0, moved);

      state.tabs = tabs;
    },
    syncTabUid: (state, action) => {
      const { oldUid, newUid } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === oldUid);
      if (tab) {
        if (state.recentTabCycle) updateTabVisitHistory(state);
        tab.uid = newUid;
        state.recentTabCycle = null;
        state.recentlyUsedTabUids = (state.recentlyUsedTabUids || []).map((uid) => uid === oldUid ? newUid : uid);
        if (tab.type === 'folder-settings') {
          tab.folderUid = newUid;
        }
        if (state.activeTabUid === oldUid) {
          state.activeTabUid = newUid;
        }
      }
    },
    restoreTabs: (state, action) => {
      const { collection, tabs: snapshotTabs, activeTab } = action.payload;
      const collectionUid = collection.uid;

      const activeTabWasInCollection = state.tabs.some(
        (t) => t.uid === state.activeTabUid && t.collectionUid === collectionUid
      );

      state.tabs = state.tabs.filter((t) => t.collectionUid !== collectionUid);

      if (activeTabWasInCollection) {
        state.activeTabUid = null;
      }

      // Drop request tabs remapped by bru↔yml migrate that no longer match collection format
      const staleExt = collection.format === 'yml' ? /\.bru$/i : /\.ya?ml$/i;

      (snapshotTabs || []).forEach((snapshotTab) => {
        if (typeof snapshotTab.pathname === 'string' && staleExt.test(snapshotTab.pathname)) {
          return;
        }

        const tab = deserializeTab(snapshotTab, collection);

        ensureTabUid(tab);

        if (normalizeMockTabType(tab.type) === 'mock-server' && tab.mockServerUid) {
          const existingTab = findMockServerTab(state.tabs, tab.mockServerUid);
          if (existingTab) {
            if (checkIsActiveTab(tab, activeTab, collection)) {
              state.activeTabUid = ensureTabUid(existingTab);
            }
            return;
          }
          tab.type = 'mock-server';
        }

        state.tabs.push(tab);

        if (checkIsActiveTab(tab, activeTab, collection)) {
          state.activeTabUid = tab.uid;
        }
      });

      if (!state.activeTabUid && activeTabWasInCollection) {
        state.activeTabUid = state.tabs.find((t) => t.collectionUid === collectionUid)?.uid || null;
      }
      updateTabVisitHistory(state);
    },
    updateTabState: (state, action) => {
      const { uid, tabState } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === uid);
      if (tab) {
        tab.tabState = { ...tab.tabState, ...tabState };
      }
    },
    setTabAppPreview: (state, action) => {
      const { uid, appPreview } = action.payload;
      const tab = find(state.tabs, (t) => t.uid === uid);
      if (tab) {
        tab.appPreview = appPreview;
      }
    },
    reopenLastClosedTab: (state, action) => {
      const collectionUid = action.payload?.collectionUid;
      // Find the last closed tab for this collection (LIFO). If no collectionUid is
      // available, reopen the latest closed tab globally.
      const index = collectionUid
        ? state.recentlyClosedTabs.findLastIndex((t) => t.collectionUid === collectionUid)
        : state.recentlyClosedTabs.length - 1;
      if (index === -1) return;

      const [tab] = state.recentlyClosedTabs.splice(index, 1);

      // Don't reopen if a tab with this uid already exists
      const alreadyOpen = state.tabs.some((t) => t.uid === tab.uid);
      if (alreadyOpen) return;

      state.tabs.push(tab);
      state.activeTabUid = tab.uid;
      updateTabVisitHistory(state);
    },
    removeRecentlyClosedTabs: (state, action) => {
      const { tabUids } = action.payload;
      state.recentlyClosedTabs = state.recentlyClosedTabs.filter((tab) => !tabUids.includes(tab.uid));
    }
  }
});

export const {
  addTab,
  focusTab,
  clearActiveTab,
  cycleRecentlyUsedTab,
  finishRecentTabCycle,
  switchTab,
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
  restoreTabs,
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
