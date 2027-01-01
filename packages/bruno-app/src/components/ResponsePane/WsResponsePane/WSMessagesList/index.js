import React, { useState, useRef, useEffect, useCallback, memo } from 'react';
import classnames from 'classnames';
import StyledWrapper from './StyledWrapper';
import { IconExclamationCircle, IconChevronRight, IconInfoCircle, IconChevronDown, IconArrowUpRight, IconArrowDownLeft } from '@tabler/icons';
import CodeEditor from 'components/CodeEditor/index';
import { useTheme } from 'providers/Theme';
import { useSelector } from 'react-redux';
import { Virtuoso } from 'react-virtuoso';
import { formatHexView, formatResponse } from 'utils/common';
import { detectContentTypeFromBase64, PREVIEW_FORMAT_OPTIONS, getPreviewMode } from 'utils/response';
import { isJSON } from 'utils/codemirror/lang-detect';
import { getClientCertificateGuidance, getTlsClientCertificateIssue } from 'utils/network/client-certificate-error';
import QueryResultPreview from 'components/ResponsePane/QueryResult/QueryResultPreview';
import QueryResultTypeSelector from 'components/ResponsePane/QueryResult/QueryResultTypeSelector';
import ResponseCopy from 'components/ResponsePane/ResponseCopy';
import StatusBadge from 'ui/StatusBadge';
import get from 'lodash/get';

const MESSAGE_FORMAT_OPTIONS = PREVIEW_FORMAT_OPTIONS.filter((option) => option.id !== 'javascript');

const getMessageKey = (message) => `${message.timestamp}-${message.seq}`;

const formatMessage = (message, format) => {
  if (format === 'hex') {
    return formatHexView(Buffer.from(message.dataBuffer, 'base64'));
  }
  return formatResponse(message.message, message.dataBuffer, format);
};

const EVENT_BADGE_STATUSES = ['success', 'info', 'warning'];

const getEventBadgeStatus = (event) => {
  const normalizedEvent = event.toLowerCase();
  if (normalizedEvent.includes('error') || normalizedEvent.includes('fail')) return 'danger';
  const charCodeSum = [...event].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return EVENT_BADGE_STATUSES[charCodeSum % EVENT_BADGE_STATUSES.length];
};

const getMessageText = (message) => (typeof message === 'string' ? message : JSON.stringify(message));

/**
 *
 * @param {"incoming"|"outgoing"|"info"} type
 */
const TypeIcon = ({ type }) => {
  const commonProps = {
    size: 18
  };
  return {
    incoming: <IconArrowDownLeft {...commonProps} />,
    outgoing: <IconArrowUpRight {...commonProps} />,
    info: <IconInfoCircle {...commonProps} />,
    error: <IconExclamationCircle {...commonProps} />
  }[type];
};

const WSMessageItem = memo(({ message, isOpen, onToggle, selectedFormat, onFormatChange, isPreview, onPreviewToggle, item, collection }) => {
  const preferences = useSelector((state) => state.app.preferences);
  const { displayedTheme } = useTheme();
  const [isNew, setIsNew] = useState(false);
  const notified = useRef(false);

  const isIncoming = message.type === 'incoming';
  const isInfo = message.type === 'info';
  const isError = message.type === 'error';
  const isOutgoing = message.type === 'outgoing';
  const messageKey = getMessageKey(message);
  const format = selectedFormat ?? (isJSON(message.message) ? 'json' : 'raw');
  const codeMirrorMode = MESSAGE_FORMAT_OPTIONS.find((option) => option.id === format).codeMirrorMode;
  const selectedTab = isPreview ? 'preview' : 'editor';
  const contentType = detectContentTypeFromBase64(message.dataBuffer);
  const editorText = isOpen && !isPreview ? formatMessage(message, format) : '';

  useEffect(() => {
    if (notified.current === true) return;
    const dateDiff = Date.now() - new Date(message.timestamp).getTime();
    if (dateDiff < 1000 * 10) {
      setIsNew(true);
      const timer = setTimeout(() => {
        notified.current = true;
        setIsNew(false);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [message.timestamp]);

  const canOpenMessage = !isInfo && !isError;
  const tlsCertificateIssue = isError ? getTlsClientCertificateIssue(message.message) : null;
  const guidance = tlsCertificateIssue
    ? getClientCertificateGuidance({ issue: tlsCertificateIssue, item, collection, preferences })
    : null;
  const rawMessageText = getMessageText(message.message);
  const messageText = guidance ? `${guidance.title}. ${guidance.message}` : rawMessageText;

  const handleToggle = () => {
    if (!canOpenMessage) return;
    onToggle?.(messageKey);
  };

  return (
    <div
      data-testid={isError ? 'ws-message-error' : 'ws-message'}
      className={classnames('ws-message flex flex-col', {
        'ws-incoming': isIncoming,
        'ws-outgoing': isOutgoing,
        'ws-info': isInfo,
        'ws-error': isError,
        'open': isOpen,
        'new': isNew
      })}
    >
      <div
        className={classnames('ws-message-header flex items-center justify-between p-2', {
          'cursor-pointer': canOpenMessage,
          'cursor-not-allowed': !canOpenMessage
        })}
        onClick={handleToggle}
      >
        <div className="flex min-w-0 shrink items-center">
          <span className="message-type-icon">
            <TypeIcon type={message.type} />
          </span>
          {message.event && (
            <StatusBadge
              status={getEventBadgeStatus(message.event)}
              size="md"
              className="event-badge ml-3 shrink-0 max-w-48"
              data-testid="sse-event-badge"
            >
              <span className="truncate" title={message.event}>{message.event}</span>
            </StatusBadge>
          )}
          <span
            data-testid="ws-message-content"
            className={classnames('ml-3 max-w-full message-content', guidance ? 'break-words min-w-0' : 'text-ellipsis overflow-hidden text-nowrap')}
            title={guidance ? rawMessageText : undefined}
          >
            {messageText}
          </span>
        </div>
        <div className="flex shrink-0 gap-2 items-center">
          {isOpen && (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <QueryResultTypeSelector
                formatOptions={MESSAGE_FORMAT_OPTIONS}
                formatValue={format}
                onFormatChange={(newFormat) => onFormatChange(messageKey, newFormat)}
                onPreviewTabSelect={() => onPreviewToggle(messageKey)}
                selectedTab={selectedTab}
                isActiveTab
              />
              <ResponseCopy data={isPreview ? message.message : editorText} />
            </div>
          )}
          {message.timestamp && (
            <span className="message-timestamp">{new Date(message.timestamp).toISOString()}</span>
          )}
          {canOpenMessage
            ? (
                <span className="chevron-icon">
                  {isOpen ? (
                    <IconChevronDown size={16} strokeWidth={1.5} />
                  ) : (
                    <IconChevronRight size={16} strokeWidth={1.5} />
                  )}
                </span>
              )
            : <span className="w-4"></span>}
        </div>
      </div>
      {isOpen && (
        <div className="ws-message-body px-2 h-[300px] w-full">
          {isPreview ? (
            <QueryResultPreview
              selectedTab="preview"
              data={message.message}
              dataBuffer={message.dataBuffer}
              item={item}
              contentType={contentType}
              collection={collection}
              previewMode={getPreviewMode(format, contentType)}
              displayedTheme={displayedTheme}
            />
          ) : (
            <CodeEditor
              mode={codeMirrorMode}
              theme={displayedTheme}
              enableLineWrapping={format !== 'hex'}
              font={preferences.codeFont || 'default'}
              fontSize={get(preferences, 'font.codeFontSize')}
              value={editorText}
              item={item}
              collection={collection}
              readOnly
            />
          )}
        </div>
      )}
    </div>
  );
});

const toggleSetItem = (set, key) => {
  const next = new Set(set);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
};

const WSMessagesList = ({ messages = [], item, collection }) => {
  const virtuosoRef = useRef(null);
  const [scrollerElement, setScrollerElement] = useState(null);
  const [openMessages, setOpenMessages] = useState(new Set());
  const [messageFormats, setMessageFormats] = useState(new Map());
  const [previewMessages, setPreviewMessages] = useState(new Set());
  const userScrolledAwayRef = useRef(false);

  const handleMessageToggle = useCallback((messageKey) => {
    setOpenMessages((prev) => toggleSetItem(prev, messageKey));
  }, []);

  const handleFormatChange = useCallback((messageKey, format) => {
    setMessageFormats((prev) => new Map(prev).set(messageKey, format));
  }, []);

  const handlePreviewToggle = useCallback((messageKey) => {
    setPreviewMessages((prev) => toggleSetItem(prev, messageKey));
  }, []);

  useEffect(() => {
    if (!scrollerElement) return;

    const handleWheel = (e) => {
      // deltaY < 0 means scrolling up
      if (e.deltaY < 0) {
        userScrolledAwayRef.current = true;
      }
    };

    scrollerElement.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      scrollerElement.removeEventListener('wheel', handleWheel);
    };
  }, [scrollerElement]);

  const handleAtBottomStateChange = useCallback((atBottom) => {
    if (atBottom) {
      // User scrolled back to bottom, re-enable auto-scroll
      userScrolledAwayRef.current = false;
    }
  }, []);

  const followOutput = useCallback((isAtBottom) => {
    // Don't auto-scroll if user has scrolled away or has messages open
    if (userScrolledAwayRef.current || openMessages.size > 0) {
      return false;
    }
    if (isAtBottom) {
      return 'smooth';
    }
    return false;
  }, [openMessages.size]);

  const renderItem = useCallback((_, msg) => {
    const messageKey = getMessageKey(msg);
    return (
      <WSMessageItem
        message={msg}
        isOpen={openMessages.has(messageKey)}
        onToggle={handleMessageToggle}
        selectedFormat={messageFormats.get(messageKey)}
        onFormatChange={handleFormatChange}
        isPreview={previewMessages.has(messageKey)}
        onPreviewToggle={handlePreviewToggle}
        item={item}
        collection={collection}
      />
    );
  }, [openMessages, handleMessageToggle, messageFormats, handleFormatChange, previewMessages, handlePreviewToggle, item, collection]);

  const computeItemKey = useCallback((_, msg) => getMessageKey(msg), []);

  if (!messages.length) {
    return <StyledWrapper><div className="empty-state">No messages yet.</div></StyledWrapper>;
  }

  return (
    <StyledWrapper className="ws-messages-list flex flex-col">
      <Virtuoso
        ref={virtuosoRef}
        scrollerRef={setScrollerElement}
        data={messages}
        itemContent={renderItem}
        computeItemKey={computeItemKey}
        followOutput={followOutput}
        initialTopMostItemIndex={messages.length - 1}
        atBottomStateChange={handleAtBottomStateChange}
      />
    </StyledWrapper>
  );
};

export default WSMessagesList;
