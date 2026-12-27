import { useCallback, useRef, useState } from 'react';
import { getTabbableElements } from '../../utils/focus';

const keepTabInside = (dialog, event) => {
  const tabbable = getTabbableElements(dialog);
  const first = tabbable[0];
  const last = tabbable[tabbable.length - 1];
  const focused = document.activeElement;
  if (!dialog.contains(focused) || focused === dialog) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && focused === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && focused === last) {
    event.preventDefault();
    first.focus();
  }
};

const useDialogFocusTrap = ({ onEscape }) => {
  const [opener] = useState(() => document.activeElement);
  const dialogRef = useRef(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const attachDialog = useCallback((dialog) => {
    dialogRef.current = dialog;
    if (!dialog.contains(document.activeElement)) {
      dialog.focus();
    }
    let lastFocused = document.activeElement;

    const isInAnotherDialog = (element) => !dialog.contains(element) && element.closest('[role="dialog"]') !== null;

    const handleFocusIn = (event) => {
      if (dialog.contains(event.target)) {
        lastFocused = event.target;
      } else if (!isInAnotherDialog(event.target)) {
        (lastFocused.isConnected && !lastFocused.closest('[inert]') ? lastFocused : dialog).focus();
      }
    };

    const handleKeyDown = (event) => {
      if (isInAnotherDialog(event.target)) {
        return;
      }
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onEscapeRef.current();
      } else if (event.key === 'Tab') {
        keepTabInside(dialog, event);
      }
    };
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    };
  }, [opener]);

  return { dialogRef, attachDialog };
};

export default useDialogFocusTrap;
