import React, { Suspense, isValidElement } from 'react';
import toast from 'react-hot-toast';

// The errors Rspack's runtime throws when a JS or CSS chunk can't be fetched.
export const isChunkLoadError = (error) => error?.name === 'ChunkLoadError' || error?.code === 'CSS_CHUNK_LOAD_FAILED';

// Contains chunk-load failures only, so a missing chunk (e.g. a broken path in a packaged build)
// doesn't take down the whole window. Every other render error is rethrown to the nearest
// boundary above, which keeps existing recovery UI such as TabPanelErrorBoundary working.
class LazyLoadErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, errorInfo) {
    if (!isChunkLoadError(error)) {
      return;
    }
    console.error('[LazyLoad] Failed to load a lazy component:', error, errorInfo);
    toast.error('Part of Bruno failed to load. Restart the app and try again.', { id: 'lazy-load-error' });
    // React caches a failed lazy import, so retrying in place can't succeed. Closing the
    // component instead resets the parent's open state, so its trigger isn't left stuck.
    this.props.onLoadError?.();
  }

  render() {
    const { error } = this.state;
    if (error && !isChunkLoadError(error)) {
      throw error;
    }
    if (error) {
      return null;
    }
    return this.props.children;
  }
}

// Wraps a React.lazy component: shows `fallback` while its chunk loads and contains load failures.
// When the wrapped element takes an `onClose` (modals), it is called if the chunk fails to load.
const LazyLoad = ({ fallback = null, children }) => (
  <LazyLoadErrorBoundary onLoadError={isValidElement(children) ? children.props.onClose : undefined}>
    <Suspense fallback={fallback}>{children}</Suspense>
  </LazyLoadErrorBoundary>
);

export default LazyLoad;
