import { debounce } from 'lodash';
import { useTheme } from 'providers/Theme/index';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { formatResponse, getContentType } from 'utils/common';
import { runJqFilter } from 'utils/common/jq-service';
import {
  getDefaultResponseFormat,
  detectContentTypeFromBase64,
  RAW_FORMAT_OPTIONS,
  PREVIEW_FORMAT_OPTIONS,
  getPreviewMode
} from 'utils/response';
import LargeResponseWarning from '../LargeResponseWarning';
import HttpVersionError from './HttpVersionError';
import QueryResultFilter from './QueryResultFilter';
import QueryResultPreview from './QueryResultPreview';
import StyledWrapper from './StyledWrapper';

const formatErrorMessage = (error) => {
  if (!error) return 'Something went wrong';

  const remoteMethodError = 'Error invoking remote method \'send-http-request\':';

  if (error?.includes(remoteMethodError)) {
    const parts = error.split(remoteMethodError);
    return parts[1]?.trim() || error;
  }

  return error;
};

// Custom hook to determine the initial format and tab based on the data buffer and headers
export const useInitialResponseFormat = (dataBuffer, headers) => {
  return useMemo(() => {
    const detectedContentType = detectContentTypeFromBase64(dataBuffer);
    const contentType = getContentType(headers);

    // Wait until both content types are available
    if (detectedContentType === null || contentType === undefined) {
      return { initialFormat: null, initialTab: null, contentType: contentType };
    }

    const initial = getDefaultResponseFormat(contentType);
    return { initialFormat: initial.format, initialTab: initial.tab, contentType: contentType };
  }, [dataBuffer, headers]);
};

// Custom hook to determine preview format options based on content type
export const useResponsePreviewFormatOptions = (dataBuffer, headers) => {
  return useMemo(() => {
    const detectedContentType = detectContentTypeFromBase64(dataBuffer);
    const contentType = getContentType(headers);

    const byteFormatTypes = ['image', 'video', 'audio', 'pdf', 'zip'];

    const isByteFormatType = (contentType) => {
      if (contentType.toLowerCase().includes('svg')) return false; // SVG is text-based
      return byteFormatTypes.some((type) => contentType.includes(type));
    };

    const getContentTypeToCheck = () => {
      if (detectedContentType) {
        return detectedContentType;
      }
      return contentType;
    };

    const contentTypeToCheck = getContentTypeToCheck();

    if (contentTypeToCheck && isByteFormatType(contentTypeToCheck)) {
      // Return only raw format options (no structured formats)
      return RAW_FORMAT_OPTIONS;
    }

    // Return all format options
    return PREVIEW_FORMAT_OPTIONS;
  }, [dataBuffer, headers]);
};

const QueryResult = ({
  item,
  collection,
  data,
  dataBuffer,
  disableRunEventListener,
  headers,
  error,
  selectedFormat, // one of the options in PREVIEW_FORMAT_OPTIONS
  selectedTab, // 'editor' or 'preview'
  filter,
  filterExpanded,
  onFilterChange,
  onFilterExpandChange,
  docKey
}) => {
  const contentType = getContentType(headers);
  const [filterType, setFilterType] = useState('jsonpath');
  const [jqResult, setJqResult] = useState(null);
  const [jqError, setJqError] = useState(null);
  const [showLargeResponse, setShowLargeResponse] = useState(false);
  const { displayedTheme } = useTheme();

  // Local state gives immediate input feedback; the debounced `filter` prop drives the filtering.
  // The component is remounted per tab, so the initial value is enough to seed it from the tab.
  const [filterInput, setFilterInput] = useState(filter || '');
  const onFilterChangeRef = useRef(onFilterChange);
  useEffect(() => { onFilterChangeRef.current = onFilterChange; });

  const debouncedFilterChange = useMemo(
    () => debounce((value) => {
      onFilterChangeRef.current?.(value);
    }, 300),
    []
  );
  useEffect(() => () => debouncedFilterChange.cancel(), [debouncedFilterChange]);

  const responseSize = useMemo(() => {
    const response = item.response || {};
    if (typeof response.size === 'number') {
      return response.size;
    }

    // Fallback: estimate from base64 length (base64 is ~4/3 of original size)
    if (dataBuffer && typeof dataBuffer === 'string') {
      return Math.floor(dataBuffer.length * 0.75);
    }
    return 0;
  }, [dataBuffer, item.response]);

  const maxPreviewSizeMB = useSelector((state) => state.app.preferences.response.maxPreviewSizeMB);
  const isLargeResponse = responseSize > maxPreviewSizeMB * 1024 * 1024;

  const detectedContentType = useMemo(() => {
    return detectContentTypeFromBase64(dataBuffer);
  }, [dataBuffer, isLargeResponse]);

  // Run jq filter asynchronously when filterType is 'jq'
  useEffect(() => {
    if (filterType !== 'jq' || !filter) {
      setJqResult(null);
      setJqError(null);
      return;
    }
    let cancelled = false;
    setJqResult(null);
    setJqError(null);
    runJqFilter(data, filter)
      .then((result) => {
        if (!cancelled) {
          setJqResult(result);
          setJqError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setJqResult(null);
          setJqError(err.message);
        }
      });
    return () => { cancelled = true; };
  }, [data, filter, filterType]);

  const formattedData = useMemo(
    () => {
      if (isLargeResponse && !showLargeResponse) {
        return '';
      }
      // For jq mode with an active filter, use the async result
      if (filterType === 'jq' && filter) {
        return jqResult ?? formatResponse(data, dataBuffer, selectedFormat, null);
      }
      // For JSONPath mode, pass filter to formatResponse as before
      const jsonPathFilter = filterType === 'jsonpath' ? filter : null;
      return formatResponse(data, dataBuffer, selectedFormat, jsonPathFilter);
    },
    [data, dataBuffer, selectedFormat, filter, filterType, jqResult, isLargeResponse, showLargeResponse]
  );

  const handleFilterChange = (value) => {
    setFilterInput(value);
    debouncedFilterChange(value);
    // Clearing is cheap and happens when switching filter type; applying it immediately
    // prevents the previous expression from briefly running under the other engine
    if (!value) {
      debouncedFilterChange.flush();
    }
  };

  const previewMode = useMemo(() => getPreviewMode(selectedFormat, detectedContentType), [selectedFormat, detectedContentType]);

  const codeMirrorMode = useMemo(() => {
    // Find the codeMirrorMode from PREVIEW_FORMAT_OPTIONS (contains all format options)
    return PREVIEW_FORMAT_OPTIONS
      .filter((option) => option.type === 'item' || !option.type)
      .find((option) => option.id === selectedFormat)?.codeMirrorMode || 'text/plain';
  }, [selectedFormat]);

  const queryFilterEnabled = useMemo(() => codeMirrorMode.includes('json') && selectedFormat === 'json' && selectedTab === 'editor', [codeMirrorMode, selectedFormat, selectedTab]);
  const hasScriptError = item.preRequestScriptErrorMessage || item.postResponseScriptErrorMessage;
  const httpVersionError = hasScriptError ? null : item.response?.httpVersionError;

  return (
    <StyledWrapper
      className="w-full h-full relative flex"
      queryFilterEnabled={queryFilterEnabled}
    >
      {error && httpVersionError ? (
        <HttpVersionError item={item} collection={collection} error={formatErrorMessage(error)} source={httpVersionError.source} />
      ) : error ? (
        <div>
          {hasScriptError ? null : (
            <div className="error" style={{ whiteSpace: 'pre-line' }}>{formatErrorMessage(error)}</div>
          )}

          {error && typeof error === 'string' && error.toLowerCase().includes('self signed certificate') ? (
            <div className="mt-6 muted text-xs">
              You can disable SSL verification in the Preferences. <br />
              To open the Preferences, click on the gear icon in the bottom left corner.
            </div>
          ) : null}
        </div>
      ) : isLargeResponse && !showLargeResponse ? (
        <LargeResponseWarning
          item={item}
          collectionUid={collection?.uid}
          responseSize={responseSize}
          onRevealResponse={() => setShowLargeResponse(true)}
        />
      ) : (
        <div className="h-full flex flex-col">
          <div className="flex-1 relative">
            <div className="absolute top-0 left-0 h-full w-full" data-testid="response-preview-container">
              <QueryResultPreview
                selectedTab={selectedTab}
                data={data}
                dataBuffer={dataBuffer}
                formattedData={formattedData}
                item={item}
                contentType={detectedContentType ?? contentType}
                previewMode={previewMode}
                codeMirrorMode={codeMirrorMode}
                collection={collection}
                disableRunEventListener={disableRunEventListener}
                displayedTheme={displayedTheme}
                docKey={docKey}
              />
            </div>
            {queryFilterEnabled && (
              <QueryResultFilter
                filter={filterInput}
                filterExpanded={filterExpanded}
                onChange={handleFilterChange}
                onExpandChange={onFilterExpandChange}
                mode={codeMirrorMode}
                filterType={filterType}
                onFilterTypeChange={setFilterType}
                jqError={jqError}
              />
            )}
          </div>
        </div>
      )}
    </StyledWrapper>
  );
};

export default QueryResult;
