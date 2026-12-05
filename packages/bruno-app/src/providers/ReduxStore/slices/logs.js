import { createSlice } from '@reduxjs/toolkit';

export const TABS = {
  CONSOLE: 'console',
  NETWORK: 'network',
  PERFORMANCE: 'performance',
  TERMINAL: 'terminal'
};

export const TAB_IDENFIERS = Object.values(TABS);

const MAX_LOGS = 1000;
const MAX_DEBUG_ERRORS = 500;

export const getWsNetworkContext = (state) => {
  const workspaceUid = state.workspaces?.activeWorkspaceUid;
  return {
    workspaceUid,
    clearedAt: state.logs?.networkRequestsClearedAt?.[workspaceUid] ?? 0
  };
};

const initialState = {
  logs: [],
  debugErrors: [],
  isConsoleOpen: false,
  activeTab: 'console',
  filters: {
    info: true,
    warn: true,
    error: true,
    debug: true,
    log: true
  },
  networkFilters: {
    GET: true,
    POST: true,
    PUT: true,
    DELETE: true,
    PATCH: true,
    HEAD: true,
    OPTIONS: true
  },
  selectedRequest: null,
  networkRequestsClearedAt: {},
  wsNetworkRequests: {},
  selectedError: null
};

export const logsSlice = createSlice({
  name: 'logs',
  initialState,
  reducers: {
    addLog: (state, action) => {
      const { type, args, timestamp } = action.payload;
      const newLog = {
        id: Date.now() + Math.random(),
        type: type || 'log',
        message: args ? args.join(' ') : '',
        args: args || [],
        timestamp: timestamp || new Date().toISOString()
      };

      state.logs.push(newLog);

      if (state.logs.length > MAX_LOGS) {
        state.logs = state.logs.slice(-MAX_LOGS);
      }
    },
    addDebugError: (state, action) => {
      const { message, stack, filename, lineno, colno, args, timestamp } = action.payload;
      const newError = {
        id: Date.now() + Math.random(),
        message: message || 'Unknown error',
        stack: stack,
        filename: filename,
        lineno: lineno,
        colno: colno,
        args: args || [],
        timestamp: timestamp || new Date().toISOString()
      };

      state.debugErrors.push(newError);

      if (state.debugErrors.length > MAX_DEBUG_ERRORS) {
        state.debugErrors = state.debugErrors.slice(-MAX_DEBUG_ERRORS);
      }
    },
    clearLogs: (state) => {
      state.logs = [];
    },
    clearDebugErrors: (state) => {
      state.debugErrors = [];
    },
    openConsole: (state) => {
      state.isConsoleOpen = true;
    },
    closeConsole: (state) => {
      state.isConsoleOpen = false;
    },
    setActiveTab: (state, action) => {
      state.activeTab = action.payload;
    },
    updateFilter: (state, action) => {
      const { filterType, enabled } = action.payload;
      state.filters[filterType] = enabled;
    },
    toggleAllFilters: (state, action) => {
      const enabled = action.payload;
      Object.keys(state.filters).forEach((key) => {
        state.filters[key] = enabled;
      });
    },
    updateNetworkFilter: (state, action) => {
      const { method, enabled } = action.payload;
      state.networkFilters[method] = enabled;
    },
    toggleAllNetworkFilters: (state, action) => {
      const enabled = action.payload;
      Object.keys(state.networkFilters).forEach((key) => {
        state.networkFilters[key] = enabled;
      });
    },
    setSelectedRequest: (state, action) => {
      state.selectedRequest = action.payload;
    },
    clearNetworkRequests: (state, action) => {
      const { workspaceUid, clearedAt } = action.payload;
      state.networkRequestsClearedAt[workspaceUid] = clearedAt;
      delete state.wsNetworkRequests[workspaceUid];
      state.selectedRequest = null;
    },
    recordWsNetworkRequest: (state, action) => {
      const { workspaceUid, clearedAt, collectionUid, itemUid, request, timestamp, isMessage } = action.payload;
      // Handshakes and sends that started before Clear must not put a row back.
      if (!workspaceUid || clearedAt !== (state.networkRequestsClearedAt[workspaceUid] ?? 0)) return;

      const entries = (state.wsNetworkRequests[workspaceUid] ||= []);
      // A send on an already-listed connection does not need a second row.
      if (isMessage && entries.some((entry) => entry.collectionUid === collectionUid && entry.itemUid === itemUid)) return;

      entries.push({
        type: 'request',
        collectionUid,
        itemUid,
        timestamp,
        data: { request, timestamp }
      });
    },
    clearSelectedRequest: (state) => {
      state.selectedRequest = null;
    },
    setSelectedError: (state, action) => {
      state.selectedError = action.payload;
    },
    clearSelectedError: (state) => {
      state.selectedError = null;
    }
  }
});

export const {
  addLog,
  addDebugError,
  clearLogs,
  clearDebugErrors,
  openConsole,
  closeConsole,
  setActiveTab,
  updateFilter,
  toggleAllFilters,
  updateNetworkFilter,
  toggleAllNetworkFilters,
  setSelectedRequest,
  clearNetworkRequests,
  recordWsNetworkRequest,
  clearSelectedRequest,
  setSelectedError,
  clearSelectedError
} = logsSlice.actions;

export default logsSlice.reducer;
