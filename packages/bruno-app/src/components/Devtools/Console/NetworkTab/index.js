import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { usePersistedState } from 'hooks/usePersistedState';
import { useSelector, useDispatch } from 'react-redux';
import {
  IconNetwork,
  IconArrowUp,
  IconArrowDown
} from '@tabler/icons';
import {
  setSelectedRequest
} from 'providers/ReduxStore/slices/logs';
import { useResizableColumns } from 'hooks/useResizableColumns';
import useOnVisible from 'hooks/useOnVisible';
import { formatDuration } from 'utils/common';
import StyledWrapper from './StyledWrapper';
import { sortRequests } from './utils';

const COLUMNS = [
  { key: 'method', label: 'Method', width: 80, align: 'left' },
  { key: 'status', label: 'Status', width: 70, align: 'left' },
  { key: 'domain', label: 'Domain', width: 180, align: 'left' },
  { key: 'path', label: 'Path', width: 300, align: 'left' },
  { key: 'time', label: 'Time', width: 110, align: 'left' },
  { key: 'duration', label: 'Duration', width: 100, align: 'right' },
  { key: 'size', label: 'Size', width: 80, align: 'right' }
];

const MethodBadge = ({ method }) => {
  const methodLower = method?.toLowerCase() || 'get';

  return (
    <span className={`method-badge ${methodLower}`}>
      {method?.toUpperCase() || 'GET'}
    </span>
  );
};

const StatusBadge = ({ status, statusCode }) => {
  const displayStatus = statusCode || status;

  return (
    <span className="status-badge">
      {displayStatus}
    </span>
  );
};

const RequestRow = ({ request, isSelected, onClick, gridTemplateColumns }) => {
  const { data } = request;
  const { request: req, response: res, timestamp } = data;

  const formatTime = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3
    });
  };

  const formatSize = (size) => {
    if (!size) return '-';
    if (size < 1024) return `${size}B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
    return `${(size / (1024 * 1024)).toFixed(1)}MB`;
  };

  const getUrl = () => {
    return req?.url || 'Unknown URL';
  };

  const getDomain = () => {
    try {
      const url = new URL(getUrl());
      return url.hostname;
    } catch {
      return getUrl();
    }
  };

  const getPath = () => {
    try {
      const url = new URL(getUrl());
      return url.pathname + url.search;
    } catch {
      return getUrl();
    }
  };

  return (
    <div
      className={`request-row ${isSelected ? 'selected' : ''}`}
      onClick={onClick}
      style={{ gridTemplateColumns }}
      data-testid="network-request-row"

    >
      <div className="request-method">
        <MethodBadge method={req?.method} />
      </div>

      <div className="request-status">
        <StatusBadge status={res?.status} statusCode={res?.statusCode} />
      </div>

      <div className="request-domain" title={getDomain()}>
        {getDomain()}
      </div>

      <div className="request-path" title={getPath()}>
        {getPath()}
      </div>

      <div className="request-time">
        {formatTime(timestamp)}
      </div>

      <div className="request-duration">
        {res?.duration ? formatDuration(res.duration) : '-'}
      </div>

      <div className="request-size">
        {formatSize(res?.size)}
      </div>
    </div>
  );
};

const requestKey = (request) => request && `${request.collectionUid}-${request.itemUid}-${request.timestamp}`;

const NetworkTab = ({ requests: allRequests, hasOlderRequests = false, onLoadOlderRequests }) => {
  const dispatch = useDispatch();
  const [sortConfig, setSortConfig] = usePersistedState({ key: 'devtools-network-sort', default: { key: null, direction: null } });
  const [savedColWidths, setSavedColWidths] = usePersistedState({ key: 'devtools-network-col-widths', default: null });

  const {
    containerRef,
    gridTemplateColumns,
    separatorPositions,
    resizingIdx,
    handleResizeStart
  } = useResizableColumns({
    defaultWidths: COLUMNS.map((c) => c.width),
    initialWidths: savedColWidths,
    minColWidth: 60,
    onResizeEnd: setSavedColWidths
  });

  const { networkFilters, selectedRequest } = useSelector((state) => state.logs);

  const filteredRequests = useMemo(() => {
    return allRequests.filter((request) => {
      const method = request.data?.request?.method?.toUpperCase() || 'GET';
      return networkFilters[method];
    });
  }, [allRequests, networkFilters]);

  const handleRequestClick = (request) => dispatch(setSelectedRequest(request));

  const handleHeaderClick = (key) => {
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return { key: null, direction: null };
    });
  };

  const sortedRequests = useMemo(
    () => sortRequests(filteredRequests, sortConfig.key, sortConfig.direction),
    [filteredRequests, sortConfig]
  );

  const listRef = useRef(null);
  const loadOlderRef = useRef(null);
  const pendingLoad = useRef(null);
  const setListRef = useCallback((node) => {
    containerRef(node);
    listRef.current = node;
  }, [containerRef]);

  const isSorted = Boolean(sortConfig.key && sortConfig.direction);

  const loadOlderRequests = useCallback(() => {
    if (listRef.current) {
      pendingLoad.current = { scrollHeight: listRef.current.scrollHeight, firstRequestKey: requestKey(sortedRequests[0]) };
    }
    onLoadOlderRequests();
  }, [onLoadOlderRequests, sortedRequests]);

  useOnVisible(loadOlderRef, loadOlderRequests, hasOlderRequests && !isSorted);

  useLayoutEffect(() => {
    pendingLoad.current = null;
  }, [networkFilters, isSorted]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const pending = pendingLoad.current;
    if (!list || !pending || requestKey(sortedRequests[0]) === pending.firstRequestKey) return;
    list.scrollTop += list.scrollHeight - pending.scrollHeight;
    pendingLoad.current = null;
  }, [sortedRequests]);

  useLayoutEffect(() => {
    pendingLoad.current = null;
  }, [hasOlderRequests]);

  return (
    <StyledWrapper>
      <div className="network-content">
        {filteredRequests.length === 0 ? (
          <div className="network-empty">
            <IconNetwork size={48} strokeWidth={1} />
            <p>No network requests</p>
            <span>Requests will appear here as you make API calls</span>
          </div>
        ) : (
          <div className={`requests-container${resizingIdx !== null ? ' is-resizing' : ''}`}>
            <div className="requests-header" style={{ gridTemplateColumns }}>
              {COLUMNS.map((col) => (
                <div
                  key={col.key}
                  className={`header-cell${col.align === 'right' ? ' text-right' : ''}`}
                  onClick={() => handleHeaderClick(col.key)}
                  data-testid={`network-header-${col.key}`}
                >
                  <span title={col.label}>{col.label}</span>
                  {sortConfig.key === col.key && (
                    sortConfig.direction === 'asc'
                      ? <IconArrowUp size={14} strokeWidth={2} data-testid="sort-icon-asc" />
                      : <IconArrowDown size={14} strokeWidth={2} data-testid="sort-icon-desc" />
                  )}
                </div>
              ))}
            </div>

            <div ref={setListRef} className="requests-list">
              {hasOlderRequests && !isSorted ? <div ref={loadOlderRef} data-testid="network-load-older" /> : null}
              {sortedRequests.map((request, index) => (
                <RequestRow
                  key={`${requestKey(request)}-${index}`}
                  request={request}
                  isSelected={
                    selectedRequest?.timestamp === request.timestamp
                    && selectedRequest?.itemUid === request.itemUid
                  }
                  onClick={() => handleRequestClick(request)}
                  gridTemplateColumns={gridTemplateColumns}
                />
              ))}
            </div>

            {separatorPositions.map((left, i) => (
              <div
                key={i}
                className={`col-separator${resizingIdx === i ? ' resizing' : ''}`}
                style={{ left }}
                onMouseDown={(e) => handleResizeStart(e, i)}
                data-testid={`network-col-separator-${i}`}
              />
            ))}
          </div>
        )}
      </div>
    </StyledWrapper>
  );
};

export default NetworkTab;
