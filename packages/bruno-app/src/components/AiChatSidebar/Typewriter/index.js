import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTypewriter, hasTypewriterProgress, flushTypewriters } from './useTypewriter';
import { createAppendState, renderAppendOnly } from './appendOnly';

export { flushTypewriters };
export { paceTimeline } from './pacing';

/**
 * Wraps one AI reply: children receive the text shown so far (shown) and whether it is still typing (typing).
 * Only messages that are streaming when mounted, or have unfinished progress, are animated; history shows instantly.
 */
export const TypewriterMessage = ({ id, content, isStreaming, scrollRef, followRef, onTypingChange, children }) => {
  const rootRef = useRef(null);
  const [animate] = useState(() => Boolean(isStreaming) || hasTypewriterProgress(id));
  const { shown, typing } = useTypewriter({
    id,
    text: content,
    done: !isStreaming,
    animate,
    scrollRef,
    followRef,
    rootRef
  });

  useEffect(() => {
    if (!onTypingChange) return undefined;
    onTypingChange(typing);
    return () => onTypingChange(false);
  }, [typing, onTypingChange]);

  return (
    <div ref={rootRef} className="typewriter-root">
      {children(shown, typing)}
    </div>
  );
};

/** A streaming piece of text: only appended at the end, already rendered content is never rewritten. */
export const StreamingText = ({ text, showCaret }) => {
  const hostRef = useRef(null);
  const stateRef = useRef(null);

  useEffect(() => {
    if (!stateRef.current) stateRef.current = createAppendState();
    renderAppendOnly(hostRef.current, stateRef.current, text, showCaret);
  });

  return <div ref={hostRef} className="prose markdown-body stream-text" />;
};

// React compares dangerouslySetInnerHTML by object identity, so passing a fresh object rewrites the DOM on every
// render. Leave the DOM alone while the HTML is unchanged, otherwise history messages are torn down and rebuilt
// on every typing frame, which shows up as flicker.
export const MarkdownHtml = memo(({ html }) => {
  const hostRef = useRef(null);
  useLayoutEffect(() => {
    if (hostRef.current && hostRef.current.innerHTML !== html) hostRef.current.innerHTML = html;
  }, [html]);
  return <div ref={hostRef} />;
});
MarkdownHtml.displayName = 'MarkdownHtml';
