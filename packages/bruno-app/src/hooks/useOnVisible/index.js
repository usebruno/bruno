import { useEffect } from 'react';

const useOnVisible = (ref, onVisible, enabled) => {
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onVisible();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, onVisible, enabled]);
};

export default useOnVisible;
