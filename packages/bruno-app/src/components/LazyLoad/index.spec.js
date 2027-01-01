import React, { lazy } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import LazyLoad, { isChunkLoadError } from './index';

jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }));

const chunkLoadError = () => Object.assign(new Error('Loading chunk 42 failed.'), { name: 'ChunkLoadError' });

class ParentBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    return this.state.error ? <div>parent caught: {this.state.error.message}</div> : this.props.children;
  }
}

describe('LazyLoad', () => {
  let consoleError;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('shows the fallback while loading, then the lazy component', async () => {
    const Loaded = lazy(() => Promise.resolve({ default: () => <div>loaded content</div> }));

    render(
      <LazyLoad fallback={<div>loading</div>}>
        <Loaded />
      </LazyLoad>
    );

    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(await screen.findByText('loaded content')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('contains a failed chunk load, keeps siblings rendered and closes the wrapped element', async () => {
    const Broken = lazy(() => Promise.reject(chunkLoadError()));
    const onClose = jest.fn();

    render(
      <ParentBoundary>
        <span>sibling</span>
        <LazyLoad fallback={<div>loading</div>}>
          <Broken onClose={onClose} />
        </LazyLoad>
      </ParentBoundary>
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('loading')).not.toBeInTheDocument();
    expect(screen.getByText('sibling')).toBeInTheDocument();
    expect(screen.queryByText(/parent caught/)).not.toBeInTheDocument();
  });

  it('rethrows other render errors to the boundary above', async () => {
    const Throws = () => {
      throw new Error('render bug');
    };
    const Loaded = lazy(() => Promise.resolve({ default: Throws }));

    render(
      <ParentBoundary>
        <LazyLoad>
          <Loaded />
        </LazyLoad>
      </ParentBoundary>
    );

    expect(await screen.findByText('parent caught: render bug')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('recognises JS and CSS chunk-load errors only', () => {
    expect(isChunkLoadError(chunkLoadError())).toBe(true);
    expect(isChunkLoadError(Object.assign(new Error('Loading CSS chunk 7 failed.'), { code: 'CSS_CHUNK_LOAD_FAILED' }))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});
