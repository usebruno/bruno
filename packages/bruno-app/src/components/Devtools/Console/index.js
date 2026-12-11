import { useEffect, useMemo, useRef, useState } from 'react';
import { usePersistedState } from 'hooks/usePersistedState';
import { useSelector, useDispatch } from 'react-redux';
import ReactJson from 'react-json-view';
import { useTheme } from 'providers/Theme';
import {
  IconX,
  IconTrash,
  IconBug,
  IconTerminal2,
  IconNetwork,
  IconDashboard
} from '@tabler/icons';
import {
  closeConsole,
  clearLogs,
  updateFilter,
  toggleAllFilters,
  setActiveTab,
  clearDebugErrors,
  updateNetworkFilter,
  toggleAllNetworkFilters,
  clearNetworkRequests
} from 'providers/ReduxStore/slices/logs';

import { DevToolsFilterDropdown } from './FilterDropdown';
import LogIcon from './LogIcon';
import useStoredEntries from 'hooks/useStoredEntries';
import { clearStoredEntries } from 'utils/request-exchanges';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { getWorkspaceCollections } from 'utils/collections';
import { storedExchangeToTimelineEntry } from 'utils/timeline';
import NetworkTab from './NetworkTab';
import TerminalTab from './TerminalTab';
import RequestDetailsPanel from './RequestDetailsPanel';
// import DebugTab from './DebugTab';
import ErrorDetailsPanel from './ErrorDetailsPanel';
import Performance from '../Performance';
import StyledWrapper from './StyledWrapper';
import { useResizablePanel } from 'hooks/useResizablePanel';
import { isMacOS } from 'utils/common/platform';

const MIN_DETAILS_PANEL_WIDTH = 280;
const DETAILS_PANEL_MAX_RATIO = 0.7;

const LogTimestamp = ({ timestamp }) => {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  });

  return <span className="log-timestamp">{time}</span>;
};

// Helper function to check if an object is a plain object (not a class instance)
const isPlainObject = (obj) => {
  if (typeof obj !== 'object' || obj === null) return false;
  const proto = Object.getPrototypeOf(obj);
  return proto === null || proto === Object.prototype;
};

// Helper function to transform Bruno special types back to readable format
// Extracted outside component to avoid recreation on every render
const transformBrunoTypes = (obj, seen = new WeakSet()) => {
  if (typeof obj !== 'object' || obj === null) {
    return obj;
  }

  // Guard against circular references
  if (seen.has(obj)) {
    return '[Circular]';
  }
  seen.add(obj);

  // Handle Bruno special types
  if (obj.__brunoType) {
    switch (obj.__brunoType) {
      case 'Set':
        // Transform Set to display values at top level with numeric indices
        if (Array.isArray(obj.__brunoValue)) {
          return Object.fromEntries(
            obj.__brunoValue.map((value, index) => [index, transformBrunoTypes(value, seen)])
          );
        }
        return {};
      case 'Map':
        // Transform Map to display entries at top level with => notation
        if (Array.isArray(obj.__brunoValue)) {
          const mapEntries = {};
          for (const entry of obj.__brunoValue) {
            // Defensive check: ensure entry is a valid [key, value] pair
            if (Array.isArray(entry) && entry.length >= 2) {
              const [key, value] = entry;
              mapEntries[`${String(key)} =>`] = transformBrunoTypes(value, seen);
            }
          }
          return mapEntries;
        }
        return {};
      case 'Function':
        return `[Function: ${obj.__brunoValue?.split?.('\n')?.[0]?.substring(0, 50) ?? 'anonymous'}...]`;
      case 'undefined':
        return 'undefined';
      default:
        return obj;
    }
  }

  // Handle arrays - recurse into elements
  if (Array.isArray(obj)) {
    return obj.map((item) => transformBrunoTypes(item, seen));
  }

  // Preserve non-plain objects (Date, Error, RegExp, class instances, etc.)
  if (!isPlainObject(obj)) {
    return obj;
  }

  // Only deep-clone plain objects
  const transformed = {};
  for (const [key, value] of Object.entries(obj)) {
    transformed[key] = transformBrunoTypes(value, seen);
  }
  return transformed;
};

// Helper to get metadata about Bruno types for display purposes
const getBrunoTypeMetadata = (obj) => {
  if (typeof obj !== 'object' || obj === null) {
    return {};
  }
  if (obj.__brunoType === 'Set' || obj.__brunoType === 'Map') {
    return { type: obj.__brunoType };
  }
  return {};
};

// Turns any http(s) URL inside a plain string into a marked, hoverable span.

const getLinkHint = () => (isMacOS() ? 'Hold Cmd and click to open link' : 'Hold Ctrl and click to open link');

const linkifyText = (text, key) => {
  if (!text || typeof text !== 'string') return text;
  const urlRegex = /(https?:\/\/[^\s"'()]+(?:\([^\s"'()]*\)[^\s"'()]*)*)/g;
  if (!text.match(urlRegex)) return text;
  const parts = text.split(urlRegex);
  const linkHint = getLinkHint();
  return (
    <React.Fragment key={key}>
      {parts.map((part, index) =>
        part.match(urlRegex) ? (
          <span
            key={index}
            className="log-link"
            data-url={part}
            title={linkHint}
            role="link"
            tabIndex={0}
          >
            {part}
          </span>
        ) : (
          part
        )
      )}
    </React.Fragment>
  );
};

const LogMessage = ({ message, args }) => {
  const { displayedTheme } = useTheme();

  const formatMessage = (msg, originalArgs) => {
    if (originalArgs && originalArgs.length > 0) {
      return originalArgs.map((arg, index) => {
        if (typeof arg === 'object' && arg !== null) {
          const metadata = getBrunoTypeMetadata(arg);
          const transformedArg = transformBrunoTypes(arg);

          // Determine the name to display based on the type
          let displayName = false;
          let shouldCollapse = 1; // Default: collapse at depth 1 for regular objects

          if (metadata.type === 'Map' || metadata.type === 'Set') {
            displayName = metadata.type;
            shouldCollapse = true; // Fully collapse Maps/Sets by default
          }

          return (
            <div key={index} className="log-object">
              <ReactJson
                src={transformedArg}
                theme={displayedTheme === 'light' ? 'rjv-default' : 'monokai'}
                iconStyle="triangle"
                indentWidth={2}
                collapsed={shouldCollapse}
                displayDataTypes={false}
                displayObjectSize={false}
                enableClipboard={false}
                name={displayName}
                style={{
                  backgroundColor: 'transparent',
                  fontSize: '${(props) => props.theme.font.size.sm}',
                  fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'
                }}
              />
            </div>
          );
        }
        return linkifyText(String(arg), index);
      });
    }
    return linkifyText(msg, 'msg');
  };

  const formattedMessage = formatMessage(message, args);

  return (
    <span className="log-message">
      {Array.isArray(formattedMessage) ? formattedMessage.map((item, index) => (
        <span key={index}>{item} </span>
      )) : formattedMessage}
    </span>
  );
};

const ConsoleTab = ({ logs, filters, logCounts, onFilterToggle, onToggleAll, onClearLogs }) => {
  const logsEndRef = useRef(null);
  const prevLogsCountRef = useRef(0);
  const contentAreaRef = useRef(null);

  useEffect(() => {
    // Only scroll when new logs are added, not when switching tabs
    if (logsEndRef.current && logs.length > prevLogsCountRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'auto' });
    }
    prevLogsCountRef.current = logs.length;
  }, [logs]);

  // Toggle a CSS-only class on the container while Cmd/Ctrl is held, so
  // links visually become clickable

  useEffect(() => {
    const isCmdOrCtrlPressed = (event) => (isMacOS() ? event.metaKey : event.ctrlKey);
    const updateCmdCtrlClass = (event) => {
      const el = contentAreaRef.current;
      if (!el) return;
      el.classList.toggle('cmd-ctrl-pressed', isCmdOrCtrlPressed(event));
    };
    // If the window loses focus while the modifier is held (e.g. Cmd+Tab
    // to another app), this component never receives the matching keyup,
    // so the class would otherwise stay stuck on — clear it explicitly.
    const clearCmdCtrlClass = () => {
      contentAreaRef.current?.classList.remove('cmd-ctrl-pressed');
    };
    window.addEventListener('keydown', updateCmdCtrlClass);
    window.addEventListener('keyup', updateCmdCtrlClass);
    window.addEventListener('blur', clearCmdCtrlClass);
    return () => {
      window.removeEventListener('keydown', updateCmdCtrlClass);
      window.removeEventListener('keyup', updateCmdCtrlClass);
      window.removeEventListener('blur', clearCmdCtrlClass);
    };
  }, []);

  // Single delegated click handler for every .log-link, shared by mouse and
  // keyboard activation, rather than one listener per link. Only opens the URL
  // when the modifier is held a plain click/Enter is left alone.

  const activateLogLink = (event, linkEl) => {
    const modifierPressed = isMacOS() ? event.metaKey : event.ctrlKey;
    if (!modifierPressed) return;

    event.preventDefault();
    event.stopPropagation();
    const url = linkEl.getAttribute('data-url');
    if (url) window?.ipcRenderer?.openExternal(url);
  };

  const handleContentAreaClick = (event) => {
    const linkEl = event.target.closest?.('.log-link');
    if (!linkEl) return;
    activateLogLink(event, linkEl);
  };

  // Keyboard equivalent of modifier+click: focus the link (Tab), hold the
  // same modifier, press Enter.
  const handleContentAreaKeyDown = (event) => {
    if (event.key !== 'Enter') return;
    const linkEl = event.target.closest?.('.log-link');
    if (!linkEl) return;
    activateLogLink(event, linkEl);
  };

  const filteredLogs = logs.filter((log) => filters[log.type]);

  return (
    <div className="tab-content">
      <div
        className="tab-content-area"
        ref={contentAreaRef}
        onClick={handleContentAreaClick}
        onKeyDown={handleContentAreaKeyDown}
      >
        {filteredLogs.length === 0 ? (
          <div className="console-empty">
            <IconTerminal2 size={48} strokeWidth={1} />
            <p>No logs to display</p>
            <span>Logs will appear here as your application runs</span>
          </div>
        ) : (
          <div className="logs-container">
            {filteredLogs.map((log) => (
              <div key={log.id} className={`log-entry ${log.type}`} data-testid="console-log-entry">
                <div className="log-meta">
                  <LogTimestamp timestamp={log.timestamp} />
                  <LogIcon type={log.type} />
                </div>
                <LogMessage message={log.message} args={log.args} />
              </div>
            ))}
            <div ref={logsEndRef} />
          </div>
        )}
      </div>
    </div>
  );
};

const Console = () => {
  const dispatch = useDispatch();
  const { logs, filters, activeTab, selectedRequest, selectedError, networkFilters, debugErrors, networkRequestsClearedAt } = useSelector((state) => state.logs);
  const collections = useSelector((state) => state.collections.collections);
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const activeWorkspace = useSelector(selectActiveWorkspace);
  const workspaceUid = activeWorkspace?.uid;
  const { rows: storedRequests } = useStoredEntries({
    view: 'network',
    workspaceUid,
    live: true,
    enabled: activeTab === 'network' && Boolean(workspaceUid)
  });

  const allRequests = useMemo(() => {
    const clearedAt = networkRequestsClearedAt[workspaceUid] || 0;
    const workspaceCollections = [
      ...getWorkspaceCollections({ collections, workspaces, activeWorkspace }),
      ...collections.filter((collection) => collection.uid === activeWorkspace?.scratchCollectionUid)
    ];
    const timelineRequests = workspaceCollections.flatMap((collection) => (collection.timeline || [])
      .filter((entry) => entry.type === 'request' && entry.timestamp > clearedAt));
    return [...(storedRequests || []).map(storedExchangeToTimelineEntry), ...timelineRequests].sort((a, b) => a.timestamp - b.timestamp);
  }, [storedRequests, collections, workspaces, activeWorkspace, workspaceUid, networkRequestsClearedAt]);

  const handleClearNetworkRequests = () => {
    clearStoredEntries('network', { workspaceUid }).catch((error) => console.error('Failed to clear the network requests', error));
    dispatch(clearNetworkRequests({ workspaceUid, clearedAt: Date.now() }));
  };
  const [savedDetailsPanelWidth, setSavedDetailsPanelWidth] = usePersistedState({ key: 'devtools-details-panel-width', default: 400 });
  const consoleRef = useRef(null);
  const [consoleWidth, setConsoleWidth] = useState(0);

  useEffect(() => {
    const node = consoleRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setConsoleWidth(entry.contentRect.width);
    });
    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  const detailsPanelMaxWidth = consoleWidth
    ? Math.max(MIN_DETAILS_PANEL_WIDTH, consoleWidth * DETAILS_PANEL_MAX_RATIO)
    : Number.POSITIVE_INFINITY;

  const { width: detailsPanelWidth, handleDragStart: handleDetailsPanelDragStart } = useResizablePanel({
    initialWidth: savedDetailsPanelWidth,
    minWidth: MIN_DETAILS_PANEL_WIDTH,
    maxWidth: detailsPanelMaxWidth,
    direction: 'right',
    onResizeEnd: (newWidth) => setSavedDetailsPanelWidth(newWidth)
  });

  const logCounts = logs.reduce((counts, log) => {
    counts[log.type] = (counts[log.type] || 0) + 1;
    return counts;
  }, {});

  const filteredLogs = logs.filter((log) => filters[log.type]);
  const filteredRequests = allRequests.filter((request) => {
    const method = request.data?.request?.method?.toUpperCase() || 'GET';
    return networkFilters[method];
  });

  const requestCounts = allRequests.reduce((counts, request) => {
    const method = request.data?.request?.method?.toUpperCase() || 'GET';
    counts[method] = (counts[method] || 0) + 1;
    return counts;
  }, {});

  const handleFilterToggle = (filterType, enabled) => {
    dispatch(updateFilter({ filterType, enabled }));
  };

  const handleNetworkFilterToggle = (method, enabled) => {
    dispatch(updateNetworkFilter({ method, enabled }));
  };

  const handleClearLogs = () => {
    dispatch(clearLogs());
  };

  const handleClearDebugErrors = () => {
    dispatch(clearDebugErrors());
  };

  const handlecloseConsole = () => {
    dispatch(closeConsole());
  };

  const handleToggleAllFilters = (enabled) => {
    dispatch(toggleAllFilters(enabled));
  };

  const handleToggleAllNetworkFilters = (enabled) => {
    dispatch(toggleAllNetworkFilters(enabled));
  };

  const handleTabChange = (tab) => {
    dispatch(setActiveTab(tab));
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'console':
        return (
          <ConsoleTab
            logs={logs}
            filters={filters}
            logCounts={logCounts}
            onFilterToggle={handleFilterToggle}
            onToggleAll={handleToggleAllFilters}
            onClearLogs={handleClearLogs}
          />
        );
      case 'network':
        return <NetworkTab requests={allRequests} />;
      case 'performance':
        return <Performance />;
      case 'terminal':
        return <TerminalTab />;
      // case 'debug':
      //   return <DebugTab />;
      default:
        return (
          <ConsoleTab
            logs={logs}
            filters={filters}
            logCounts={logCounts}
            onFilterToggle={handleFilterToggle}
            onToggleAll={handleToggleAllFilters}
            onClearLogs={handleClearLogs}
          />
        );
    }
  };

  const renderTabControls = () => {
    switch (activeTab) {
      case 'console':
        return (
          <div className="tab-controls">
            <div className="filter-controls">
              <DevToolsFilterDropdown
                filters={filters}
                counts={logCounts}
                onFilterToggle={handleFilterToggle}
                onToggleAll={handleToggleAllFilters}
                headerLabel="Filter by Type"
                title="Filter logs by type"
                renderIcon={(type) => <LogIcon type={type} />}
              />
            </div>
            <div className="action-controls">
              <button
                className="control-button"
                onClick={handleClearLogs}
                title="Clear all logs"
              >
                <IconTrash size={16} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        );
      case 'network':
        return (
          <div className="tab-controls">
            <div className="filter-controls">
              <DevToolsFilterDropdown
                filters={networkFilters}
                counts={requestCounts}
                onFilterToggle={handleNetworkFilterToggle}
                onToggleAll={handleToggleAllNetworkFilters}
                headerLabel="Filter by Method"
                title="Filter requests by method"
              />
            </div>
            <div className="action-controls">
              <button
                className="control-button"
                onClick={handleClearNetworkRequests}
                title="Clear all network requests"
                data-testid="clear-network-requests"
              >
                <IconTrash size={16} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        );
      case 'terminal':
        return null; // No controls needed for terminal
      // case 'debug':
      //   return (
      //     <div className="tab-controls">
      //       <div className="action-controls">
      //         {debugErrors.length > 0 && (
      //           <button
      //             className="control-button"
      //             onClick={handleClearDebugErrors}
      //             title="Clear all errors"
      //           >
      //             <IconTrash size={16} strokeWidth={1.5} />
      //           </button>
      //         )}
      //       </div>
      //     </div>
      //   );
      default:
        return null;
    }
  };

  return (
    <StyledWrapper ref={consoleRef}>
      <div
        className="console-resize-handle"
      />

      <div className="console-header" data-testid="console-header">
        <div className="console-tabs">
          <button
            className={`console-tab ${activeTab === 'console' ? 'active' : ''}`}
            data-testid="console-tab-btn"
            onClick={() => handleTabChange('console')}
          >
            <IconTerminal2 size={16} strokeWidth={1.5} />
            <span>Console</span>
          </button>

          <button
            className={`console-tab ${activeTab === 'network' ? 'active' : ''}`}
            data-testid="network-tab"
            onClick={() => handleTabChange('network')}
          >
            <IconNetwork size={16} strokeWidth={1.5} />
            <span>Network</span>
          </button>

          <button
            className={`console-tab ${activeTab === 'performance' ? 'active' : ''}`}
            onClick={() => handleTabChange('performance')}
          >
            <IconDashboard size={16} strokeWidth={1.5} />
            <span>Performance</span>
          </button>

          <button
            className={`console-tab ${activeTab === 'terminal' ? 'active' : ''}`}
            onClick={() => handleTabChange('terminal')}
          >
            <IconTerminal2 size={16} strokeWidth={1.5} />
            <span>Terminal</span>
          </button>

          {/* <button
            className={`console-tab ${activeTab === 'debug' ? 'active' : ''}`}
            onClick={() => handleTabChange('debug')}
          >
            <IconBug size={16} strokeWidth={1.5} />
            <span>Debug</span>
          </button> */}
        </div>

        <div className="console-controls">
          {renderTabControls()}
          <button
            className="control-button close-button"
            onClick={handlecloseConsole}
            title="Close console"
          >
            <IconX size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="console-content">
        {activeTab === 'network' && selectedRequest ? (
          <div className="network-with-details">
            <div className="network-main">
              {renderTabContent()}
            </div>
            <div className="details-panel-wrapper" data-testid="details-panel" style={{ width: detailsPanelWidth }}>
              <div
                className="details-drag-handle"
                onMouseDown={handleDetailsPanelDragStart}
                data-testid="details-panel-drag-handle"
              >
                <div className="drag-request-border" />
              </div>
              <RequestDetailsPanel />
            </div>
          </div>
        ) : activeTab === 'debug' && selectedError ? (
          <div className="debug-with-details">
            <div className="debug-main">
              {renderTabContent()}
            </div>
            <ErrorDetailsPanel />
          </div>
        ) : (
          renderTabContent()
        )}
      </div>
    </StyledWrapper>
  );
};

export default Console;
