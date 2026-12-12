import { MAX_INLINE_RESPONSE_SIZE_BYTES, MAX_RESPONSE_PREVIEW_CHARACTERS } from '../responseLimits';
import React, { useRef, useState, useEffect } from 'react';
import { escapeHtml } from 'utils/response/index';
import TextPreview from './TextPreview';

const HtmlPreview = React.memo(({ data, baseUrl, responseSize = 0 }) => {
  const webviewContainerRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!webviewContainerRef.current) return;

    const checkDragging = () => {
      const hasDraggingParent = webviewContainerRef.current?.closest('.dragging');
      setIsDragging(!!hasDraggingParent);
    };

    // Watch from a common ancestor where .dragging gets added
    const watchTarget = webviewContainerRef.current.closest('.main-section')
      || document.body;

    const mutationObserver = new MutationObserver(checkDragging);
    mutationObserver.observe(watchTarget, {
      attributes: true,
      attributeFilter: ['class'],
      subtree: true
    });

    // Check initial state
    checkDragging();

    return () => mutationObserver.disconnect();
  }, []);

  const renderHtmlPreview = (data, baseUrl, isDragging, webviewContainerRef) => {
    const htmlContent = data.includes('<head>')
      ? data.replace('<head>', `<head><base href="${escapeHtml(baseUrl)}">`)
      : `<head><base href="${escapeHtml(baseUrl)}"></head>${data}`;

    const dragStyles = isDragging ? { pointerEvents: 'none', userSelect: 'none' } : {};

    return (
      <div
        ref={webviewContainerRef}
        className="h-full bg-white webview-container"
        style={dragStyles}
      >
        <webview
          src={`data:text/html; charset=utf-8,${encodeURIComponent(htmlContent)}`}
          webpreferences="disableDialogs=true, javascript=yes"
          className="h-full bg-white"
          style={dragStyles}
        />
      </div>
    );
  };

  // For all other data types, render safely as formatted text
  let displayContent = '';
  if (data === null || data === undefined) {
    displayContent = String(data);
  } else if (typeof data === 'object') {
    displayContent = JSON.stringify(data, null);
  } else {
    displayContent = String(data);
  }

  if (responseSize > MAX_INLINE_RESPONSE_SIZE_BYTES) {
    return (
      <div className="h-full flex flex-col">
        <div className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300" role="status">
          Live preview is disabled for responses larger than 1 MB to keep Bruno responsive.
        </div>
        <div className="flex-1 min-h-0">
          <TextPreview data={displayContent} maxCharacters={MAX_RESPONSE_PREVIEW_CHARACTERS} />
        </div>
      </div>
    );
  }

  return (
    <>{renderHtmlPreview(displayContent, baseUrl, isDragging, webviewContainerRef)}</>
  );
});

export default HtmlPreview;
