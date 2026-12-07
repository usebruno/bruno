import LinkifyIt from 'linkify-it';
import React, { Fragment, memo, useMemo } from 'react';
import { useChunkedReveal } from 'hooks/useChunkedReveal';
import { isHttpUrl } from 'utils/url';

const linkify = new LinkifyIt();

const TextPreview = memo(({ data, onLinkClick, maxCharacters, forceTruncated = false }) => {
  const displayData = useMemo(() => {
    if (data === null || data === undefined) {
      return String(data);
    }
    if (typeof data === 'object') {
      try {
        return JSON.stringify(data);
      } catch {
        return String(data);
      }
    }
    return String(data);
  }, [data]);

  const isTruncated = forceTruncated || (Number.isFinite(maxCharacters) && displayData.length > maxCharacters);
  const visibleData = isTruncated ? displayData.slice(0, maxCharacters) : displayData;

  // Split into plain-text and URL segments so only genuine http(s) links (never a bare
  // //host, ftp:, or mailto: match) become clickable - everything else renders as-is.
  const segments = useMemo(() => {
    if (typeof onLinkClick !== 'function') {
      return [{ text: visibleData }];
    }

    const matches = linkify.match(visibleData);
    if (!matches?.length) {
      return [{ text: visibleData }];
    }

    const parts = [];
    let cursor = 0;
    matches.forEach((match) => {
      if (!isHttpUrl(match.url)) return;
      // The URL may continue beyond the visible preview boundary.
      if (isTruncated && match.lastIndex === visibleData.length) return;
      if (match.index > cursor) {
        parts.push({ text: visibleData.slice(cursor, match.index) });
      }
      parts.push({ text: match.raw, url: match.url });
      cursor = match.lastIndex;
    });
    if (cursor < visibleData.length) {
      parts.push({ text: visibleData.slice(cursor) });
    }
    return parts;
  }, [visibleData, onLinkClick, isTruncated]);

  const [visibleCount, sentinelRef] = useChunkedReveal(segments.length);

  return (
    <div
      data-testid="text-preview-container"
      className="p-4 font-mono text-[13px] whitespace-pre-wrap break-words overflow-auto overflow-x-hidden w-full max-w-full h-full"
    >
      {segments.slice(0, visibleCount).map((segment, index) =>
        segment.url ? (
          <span
            key={index}
            data-testid="text-preview-link"
            style={{ cursor: 'pointer', textDecoration: 'underline' }}
            onClick={() => onLinkClick(segment.url)}
          >
            {segment.text}
          </span>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        )
      )}
      {visibleCount < segments.length && <div ref={sentinelRef} data-testid="text-preview-reveal-sentinel" />}
      {isTruncated && (
        <div className="mt-3 text-xs text-gray-500 dark:text-gray-400" role="status">
          Preview limited to the first {maxCharacters.toLocaleString()} characters to keep Bruno responsive. The original response is unchanged.
        </div>
      )}
    </div>
  );
});

export default TextPreview;
