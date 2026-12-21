import React, { useEffect, useMemo, useRef, useCallback } from 'react';
import find from 'lodash/find';
import classnames from 'classnames';
import { useDispatch, useSelector } from 'react-redux';
import { updateResponsePaneTab, updateResponseFormat, updateResponseViewTab, updateResponseFilter, updateResponseFilterExpanded } from 'providers/ReduxStore/slices/tabs';
import QueryResult from './QueryResult';
import Overlay from './Overlay';
import Placeholder from './Placeholder';
import ResponseHeaders from './ResponseHeaders';
import StatusCode from './StatusCode';
import ResponseTime from './ResponseTime';
import ResponseSize from './ResponseSize';
import Timeline from './Timeline';
import TestResults from './TestResults';
import TestResultsLabel from './TestResultsLabel';
import ResponseAlertsSection from './ResponseAlertsSection';
import ResponseErrorsIcon from './ResponseErrorsIcon';
import StyledWrapper from './StyledWrapper';
import ResponsePaneActions from './ResponsePaneActions';
import QueryResultTypeSelector from './QueryResult/QueryResultTypeSelector/index';
import { useInitialResponseFormat, useResponsePreviewFormatOptions } from './QueryResult/index';
import SkippedRequest from './SkippedRequest';
import ClearTimeline from './ClearTimeline/index';
import HeightBoundContainer from 'ui/HeightBoundContainer';
import ResponseStopWatch from 'components/ResponsePane/ResponseStopWatch';
import WSMessagesList from './WsResponsePane/WSMessagesList';
import ResponsiveTabs from 'ui/ResponsiveTabs';
import ActionIcon from 'ui/ActionIcon/index';
import { IconArrowsSort, IconSortAscendingLetters, IconSortDescendingLetters } from '@tabler/icons';
import useLocalStorage from 'hooks/useLocalStorage';
import { useSetAsVariable } from 'providers/SetAsVariable/context';
import useResponsePaneErrors from 'hooks/useResponsePaneErrors';
import useTimelineEntries from 'hooks/useTimelineEntries';
import useRequestLogSummary from 'hooks/useRequestLogSummary';
import { REQUEST_LOGS_PAGE_LENGTH, withStoredResults } from 'utils/request-logs';

// Width threshold for expanded right-side action buttons
const RIGHT_CONTENT_EXPANDED_WIDTH = 135;

// The icon shows the current order and the label describes what a click does next.
const HEADER_SORT_CONTROLS = {
  default: { Icon: IconArrowsSort, label: 'Sort headers A-Z', next: 'asc' },
  asc: { Icon: IconSortAscendingLetters, label: 'Sort headers Z-A', next: 'desc' },
  desc: { Icon: IconSortDescendingLetters, label: 'Clear header sort', next: 'default' }
};

const ResponsePane = ({ item, collection }) => {
  const dispatch = useDispatch();
  const tabs = useSelector((state) => state.tabs.tabs);
  const activeTabUid = useSelector((state) => state.tabs.activeTabUid);
  const isLoading = ['queued', 'sending'].includes(item.requestState);
  const [headerSortMode, setHeaderSortMode] = useLocalStorage('bruno.responseHeadersSortMode', 'default');
  const rightContentRef = useRef(null);
  const setAsVariable = useSetAsVariable();

  const response = item.response || {};
  const storedSummary = useRequestLogSummary(item.response ? item.requestUid : null);
  const { testResults, assertionResults } = withStoredResults(item, storedSummary);

  // Get the focused tab for reading persisted format/view state
  const focusedTab = find(tabs, (t) => t.uid === activeTabUid);

  // Initialize format and tab only once when data loads.
  const { initialFormat, initialTab, contentType } = useInitialResponseFormat(response?.dataBuffer, response?.headers);
  const previewFormatOptions = useResponsePreviewFormatOptions(response?.dataBuffer, response?.headers);

  // Track previous response headers to detect when content-type changes
  const previousContentRef = useRef(contentType);

  const persistedFormat = focusedTab?.responseFormat;
  const persistedViewTab = focusedTab?.responseViewTab;

  // Use persisted values from Redux, falling back to initial values or defaults
  const selectedFormat = persistedFormat ?? initialFormat ?? 'raw';
  const selectedViewTab = persistedViewTab ?? initialTab ?? 'editor';

  useEffect(() => {
    if (!focusedTab || initialFormat === null || initialTab === null) {
      return;
    }

    // Check if response headers (content-type) changed using deep comparison
    const contentTypeChanged = contentType !== previousContentRef.current;
    if (contentTypeChanged) {
      previousContentRef.current = contentType;
    }
    if (contentTypeChanged || persistedFormat === null) {
      dispatch(updateResponseFormat({ uid: item.uid, responseFormat: initialFormat }));
    }
    if (contentTypeChanged || persistedViewTab === null) {
      dispatch(updateResponseViewTab({ uid: item.uid, responseViewTab: initialTab }));
    }
  }, [contentType, initialFormat, initialTab, persistedFormat, persistedViewTab, focusedTab, item.uid, dispatch]);

  const handleFormatChange = useCallback((newFormat) => {
    dispatch(updateResponseFormat({ uid: item.uid, responseFormat: newFormat }));
  }, [dispatch, item.uid]);

  const handleViewTabChange = useCallback((newViewTab) => {
    dispatch(updateResponseViewTab({ uid: item.uid, responseViewTab: newViewTab }));
  }, [dispatch, item.uid]);

  const requestTimeline = ([...(collection.timeline || [])]).filter((obj) => {
    if (obj.itemUid === item.uid) return true;
  });
  const { rows: storedTimeline, hasMore: hasMoreStoredTimeline, loadMore: loadMoreStoredTimeline } = useTimelineEntries({
    collectionUid: collection.uid,
    itemUid: item.uid,
    pageLength: REQUEST_LOGS_PAGE_LENGTH
  });
  const hasTimeline = requestTimeline.length > 0 || storedTimeline?.length > 0;

  const selectTab = (tab) => {
    dispatch(
      updateResponsePaneTab({
        uid: item.uid,
        responsePaneTab: tab
      })
    );
  };

  const isResponseTabActive = focusedTab?.responsePaneTab === 'response';
  const responsePaneErrors = useResponsePaneErrors(item, collection, {
    isResponseTabActive,
    showResponseTab: () => selectTab('response')
  });
  const responseSize = useMemo(() => {
    if (typeof response.size === 'number') {
      return response.size;
    }

    if (!response.dataBuffer) return 0;

    try {
      // dataBuffer is base64 encoded, so we need to calculate the actual size
      const buffer = Buffer.from(response.dataBuffer, 'base64');
      return buffer.length;
    } catch (error) {
      return 0;
    }
  }, [response.size, response.dataBuffer]);
  const responseHeadersCount = typeof response.headers === 'object' ? Object.entries(response.headers).length : 0;

  const allTabs = useMemo(() => {
    return [
      {
        key: 'response',
        label: 'Response',
        indicator: null
      },
      {
        key: 'headers',
        label: 'Headers',
        indicator: responseHeadersCount > 0 ? <sup className="ml-1 font-medium">{responseHeadersCount}</sup> : null
      },
      {
        key: 'timeline',
        label: 'Timeline',
        indicator: null
      },
      {
        key: 'tests',
        label: (
          <TestResultsLabel
            results={testResults}
            assertionResults={assertionResults}
            preRequestTestResults={item.preRequestTestResults}
            postResponseTestResults={item.postResponseTestResults}
          />
        ),
        indicator: null
      }
    ];
  }, [responseHeadersCount, testResults, assertionResults, item.preRequestTestResults, item.postResponseTestResults]);

  const getTabPanel = (tab) => {
    switch (tab) {
      case 'response': {
        const isStream = item.response?.stream ?? false;
        if (isStream) {
          return <WSMessagesList order={-1} messages={item.response.data} item={item} collection={collection} />;
        }
        return (
          <QueryResult
            item={item}
            collection={collection}
            data={response.data}
            dataBuffer={response.dataBuffer}
            headers={response.headers}
            error={response.error}
            key={item.filename}
            selectedFormat={selectedFormat}
            selectedTab={selectedViewTab}
            filter={focusedTab?.responseFilter}
            filterExpanded={focusedTab?.responseFilterExpanded}
            onFilterChange={(value) => dispatch(updateResponseFilter({ uid: activeTabUid, responseFilter: value }))}
            onFilterExpandChange={(expanded) => dispatch(updateResponseFilterExpanded({ uid: activeTabUid, responseFilterExpanded: expanded }))}
          />
        );
      }
      case 'headers': {
        return <ResponseHeaders headers={response.headers} sortMode={headerSortMode} />;
      }
      case 'timeline': {
        return (
          <Timeline
            collection={collection}
            item={item}
            activeTabUid={activeTabUid}
            storedRows={storedTimeline}
            hasMoreStoredRows={hasMoreStoredTimeline}
            loadMoreStoredRows={loadMoreStoredTimeline}
          />
        );
      }
      case 'tests': {
        return (
          <TestResults
            item={item}
            results={testResults}
            assertionResults={assertionResults}
            preRequestTestResults={item.preRequestTestResults}
            postResponseTestResults={item.postResponseTestResults}
          />
        );
      }

      default: {
        return <div>404 | Not found</div>;
      }
    }
  };

  if (item.response && item.status === 'skipped') {
    return (
      <StyledWrapper className="flex h-full relative">
        <SkippedRequest />
      </StyledWrapper>
    );
  }

  if (isLoading && !item.response) {
    return (
      <StyledWrapper className="flex flex-col h-full relative">
        <Overlay item={item} collection={collection} />
      </StyledWrapper>
    );
  }

  if (!item.response && !hasTimeline) {
    return (
      <HeightBoundContainer>
        <Placeholder />
      </HeightBoundContainer>
    );
  }

  if (!activeTabUid) {
    return <div>Something went wrong</div>;
  }

  if (!focusedTab || !focusedTab.uid || !focusedTab.responsePaneTab) {
    return <div className="pb-4 px-4">An error occurred!</div>;
  }

  const alertsSection = !isLoading && isResponseTabActive ? (
    <ResponseAlertsSection item={item} collection={collection} responsePaneErrors={responsePaneErrors} />
  ) : null;

  const errorsIcon = responsePaneErrors.isCardClosed ? (
    <ResponseErrorsIcon count={responsePaneErrors.errors.length} onClick={responsePaneErrors.reopenCard} />
  ) : null;

  const headerSortControl = HEADER_SORT_CONTROLS[headerSortMode];

  const rightContent = !isLoading ? (
    <div ref={rightContentRef} className="flex justify-end items-center right-side-container gap-3">
      {focusedTab.responsePaneTab === 'headers' && item.response ? (
        <ActionIcon label={headerSortControl.label} onClick={() => setHeaderSortMode(headerSortControl.next)} data-testid="response-headers-sort">
          <headerSortControl.Icon size={16} strokeWidth={1.5} />
        </ActionIcon>
      ) : null}
      {errorsIcon}
      {isResponseTabActive && item?.response && !(item.response?.stream ?? false) ? (
        <>
          {/* Result View Tabs (Visualizations + Response Format) */}
          <div className="result-view-tabs">

            {/* Response Format */}
            <QueryResultTypeSelector
              formatOptions={previewFormatOptions}
              formatValue={selectedFormat}
              onFormatChange={handleFormatChange}
              onPreviewTabSelect={handleViewTabChange}
              selectedTab={selectedViewTab}
              isActiveTab={selectedViewTab === 'editor' || selectedViewTab === 'preview'}
              onTabSelect={() => {
                handleViewTabChange('editor');
              }}
            />
          </div>
        </>
      ) : null}
      <div className="flex items-center response-pane-status" data-testid="response-pane-status">
        <StatusCode status={response.status} isStreaming={item.response?.stream?.running} />
        {item.response?.stream?.running
          ? <ResponseStopWatch startTimestamp={item.requestSent?.timestamp} />
          : <ResponseTime duration={response.duration} />}
        <ResponseSize size={responseSize} />
      </div>

      <div className="flex items-center response-pane-actions">
        {focusedTab?.responsePaneTab === 'timeline' ? (
          <ClearTimeline item={item} collection={collection} />
        ) : item?.response && !item?.response?.error ? (
          <ResponsePaneActions
            item={item}
            collection={collection}
            responseSize={responseSize}
            selectedFormat={selectedFormat}
            selectedTab={selectedViewTab}
            data={response.data}
            dataBuffer={response.dataBuffer}
          />
        ) : null}
      </div>
    </div>
  ) : null;

  return (
    <StyledWrapper className="flex flex-col h-full relative">
      <div className="px-4">
        <ResponsiveTabs
          tabs={allTabs}
          activeTab={focusedTab.responsePaneTab}
          onTabSelect={selectTab}
          rightContent={rightContent}
          rightContentRef={rightContentRef}
          rightContentExpandedWidth={RIGHT_CONTENT_EXPANDED_WIDTH}
        />
      </div>
      <section className="response-pane-content">
        {isLoading ? <Overlay item={item} collection={collection} /> : null}
        {alertsSection}
        <div
          className={classnames('response-tab-content', { hidden: responsePaneErrors.isCardFullPane })}
          data-testid="response-tab-content"
          onContextMenu={(event) => setAsVariable.openFromDomSelection(event, { collection, item })}
        >
          {!item?.response ? (
            focusedTab?.responsePaneTab === 'timeline' && hasTimeline ? (
              <Timeline
                collection={collection}
                item={item}
                activeTabUid={activeTabUid}
                storedRows={storedTimeline}
                hasMoreStoredRows={hasMoreStoredTimeline}
                loadMoreStoredRows={loadMoreStoredTimeline}
              />
            ) : null
          ) : (
            <>{getTabPanel(focusedTab.responsePaneTab)}</>
          )}
        </div>
      </section>
    </StyledWrapper>
  );
};

export default ResponsePane;
