import React, { useState } from 'react';
import { ToastBar, resolveValue, useToaster } from 'react-hot-toast';
import { useTheme } from 'providers/Theme';
import { durationFor } from 'utils/toast';

const VISIBLE_LIMIT = 3;
const GUTTER = 8;
const PEEK = 10;
const SCALE_STEP = 0.04;
const POSITION = 'top-center';
// One width for every toast, so the pile reads as a stack of cards rather than a ragged heap.
const TOAST_WIDTH = '22.25rem';
// Above every other layer in the app — CodeEditor hints and the row-drag ghost both sit at 10000.
const TOASTER_Z_INDEX = 10100;

// Repeats of the same message collapse into one entry with a count. Non-string messages (the
// `toast.custom` React nodes) key on id so two different reports never merge into one.
const groupKey = (toast) => (typeof toast.message === 'string' ? `${toast.type}:${toast.message}` : toast.id);

export const groupToasts = (toasts) => {
  const byKey = new Map();

  // The store is newest-first, so the survivor of a group is the newest — and the longest-lived.
  toasts.forEach((toast, index) => {
    const key = groupKey(toast);
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      // Every later sighting is an older one, so this settles on the group's first toast. A
      // repeat then bumps the count in place instead of promoting the group to the front and
      // shuffling the whole pile.
      existing.anchor = index;
      existing.height = existing.height || toast.height;
      return;
    }
    byKey.set(key, { key, raw: toast, count: 1, anchor: index, height: toast.height });
  });

  // ToastBar renders a toast with no height at opacity 0 and animates it in once the height
  // arrives. A freshly raised duplicate has none, so lend it the group's — the duplicates are
  // identical, and without this the card blanks and replays its entrance on every repeat.
  const groups = [...byKey.values()]
    .sort((a, b) => a.anchor - b.anchor)
    .map((group) => ({ ...group, toast: { ...group.raw, height: group.raw.height || group.height } }));

  return groups;
};

const ToastStack = () => {
  const { theme, displayedTheme } = useTheme();
  const [hovered, setHovered] = useState(false);

  const toastOptions = {
    duration: durationFor('blank'),
    success: { duration: durationFor('success') },
    error: { duration: durationFor('error') },
    loading: { duration: durationFor('loading') },
    style: {
      // Break long word like file-path, URL etc. to prevent overflow
      overflowWrap: 'anywhere',
      // Fill the wrapper instead of ToastBar's own shrink-to-fit cap, so a one-word success and
      // a wrapped file path end up the same width.
      width: '100%',
      maxWidth: '100%',
      borderRadius: theme.border.radius.lg,
      background: displayedTheme === 'light' ? theme.background.base : theme.background.crust,
      color: theme.text
    }
  };

  const { toasts, handlers } = useToaster(toastOptions);
  const { startPause, endPause, updateHeight } = handlers;

  const groups = groupToasts(toasts).slice(0, VISIBLE_LIMIT);
  const expanded = hovered && groups.length > 1;
  const frontHeight = groups.length ? groups[0].toast.height || 0 : 0;

  const offsetFor = (index) =>
    expanded
      ? groups.slice(0, index).reduce((sum, group) => sum + (group.toast.height || 0) + GUTTER, 0)
      : index * PEEK;

  const last = groups[groups.length - 1];
  const stackHeight = expanded
    ? offsetFor(groups.length - 1) + (last.toast.height || 0)
    : frontHeight && frontHeight + (groups.length - 1) * PEEK;

  // Compares against the raw store record, not the group's lent height, so a freshly raised
  // duplicate still gets its own height written back. A clipped card reports the height it was
  // pinned to, so skip those — every toast is the front one when it is raised, which is where
  // its true height gets recorded.
  const measure = (element, group, clipped) => {
    if (!element || clipped) return;
    const height = element.offsetHeight;
    if (height && height !== group.raw.height) updateHeight(group.raw.id, height);
  };

  // Clipping the card itself rather than a wrapper around it: the card keeps its rounded bottom
  // and its shadow, and only the message inside is cut off.
  const renderToast = ({ toast, count }, clippedHeight) => {
    if (toast.type === 'custom') return resolveValue(toast.message, toast);

    return (
      <ToastBar
        toast={toast}
        position={POSITION}
        style={clippedHeight ? { height: clippedHeight, overflow: 'hidden' } : undefined}
      >
        {({ icon, message }) => (
          <>
            {icon}
            {message}
            {count > 1 ? (
              <span
                style={{
                  flexShrink: 0,
                  marginLeft: '0.25rem',
                  padding: '0 0.375rem',
                  borderRadius: theme.border.radius.lg,
                  border: `1px solid ${theme.border.subtle}`,
                  fontSize: '0.6875rem',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: '1.125rem',
                  opacity: 0.8
                }}
              >
                ×{count}
              </span>
            ) : null}
          </>
        )}
      </ToastBar>
    );
  };

  return (
    <div
      data-testid="toaster"
      style={{
        position: 'fixed',
        top: '1rem',
        left: 0,
        right: 0,
        zIndex: TOASTER_Z_INDEX,
        pointerEvents: 'none'
      }}
    >
      {/* Rendered even when empty so hover never unmounts mid-pause, leaving the queue frozen. */}
      <div
        data-expanded={expanded ? 'true' : 'false'}
        style={{
          position: 'relative',
          // Full width, not shrink-wrapped: an absolutely positioned toast resolves its
          // shrink-to-fit width against this box, and a zero-width one collapses it to one
          // character per line.
          width: '100%',
          height: stackHeight,
          transition: 'height 220ms cubic-bezier(0.21, 1.02, 0.73, 1)'
        }}
        onMouseEnter={() => {
          setHovered(true);
          startPause();
        }}
        onMouseLeave={() => {
          setHovered(false);
          endPause();
        }}
      >
        {groups.map((group, index) => {
          // A taller message behind the front toast would spill out of the pile; pinning it to the
          // front toast's height keeps the peeking edges even.
          const clippedHeight = !expanded && index > 0 && frontHeight > 0 ? frontHeight : undefined;

          return (
            <div
              // The group key, not the toast id: keying on the id would remount the card on every
              // repeat and replay the enter animation, when only the count has changed.
              key={group.key}
              style={{
                position: 'absolute',
                top: 0,
                left: '50%',
                // Custom toasts are full reports that carry their own width.
                width: group.toast.type === 'custom' ? 'auto' : TOAST_WIDTH,
                maxWidth: 'calc(100vw - 2rem)',
                transform: `translate(-50%, ${offsetFor(index)}px) scale(${expanded ? 1 : 1 - index * SCALE_STEP})`,
                transformOrigin: 'top center',
                transition: 'transform 220ms cubic-bezier(0.21, 1.02, 0.73, 1)',
                zIndex: groups.length - index,
                pointerEvents: 'auto'
              }}
            >
              <div ref={(element) => measure(element, group, clippedHeight)}>
                {renderToast(group, clippedHeight)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ToastStack;
