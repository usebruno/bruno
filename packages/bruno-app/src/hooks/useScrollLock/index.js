import { useEffect } from 'react';

const LISTENER_OPTIONS = { passive: false };

const useScrollLock = (containerRef, isLocked) => {
  useEffect(() => {
    const container = containerRef?.current;
    if (!isLocked || !container) return;

    const blockScroll = (event) => {
      if (event.target.closest('[data-tippy-root]')) return;
      event.preventDefault();
    };

    container.addEventListener('wheel', blockScroll, LISTENER_OPTIONS);
    container.addEventListener('touchmove', blockScroll, LISTENER_OPTIONS);

    return () => {
      container.removeEventListener('wheel', blockScroll, LISTENER_OPTIONS);
      container.removeEventListener('touchmove', blockScroll, LISTENER_OPTIONS);
    };
  }, [containerRef, isLocked]);
};

export default useScrollLock;
