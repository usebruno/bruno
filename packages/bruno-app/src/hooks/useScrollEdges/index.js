import { useEffect } from 'react';

const isNearTop = (node, margin) => node.scrollTop <= margin;

const isNearBottom = (node, margin) => node.scrollHeight - node.scrollTop - node.clientHeight <= margin;

const useScrollEdges = (ref, { margin, onReachTop, onReachBottom, enabled }) => {
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node) return;
    const checkEdges = () => {
      if (onReachTop && isNearTop(node, margin)) onReachTop();
      if (onReachBottom && isNearBottom(node, margin)) onReachBottom();
    };
    checkEdges();
    node.addEventListener('scroll', checkEdges, { passive: true });
    return () => node.removeEventListener('scroll', checkEdges);
  });
};

export default useScrollEdges;
