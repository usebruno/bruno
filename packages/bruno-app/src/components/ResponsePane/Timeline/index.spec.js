import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import Timeline from './index';

jest.mock('./TimelineItem/index', () => jest.fn(() => null));
jest.mock('./GrpcTimelineItem/index', () => jest.fn(() => null));

const collection = { uid: 'col-1', timeline: [], items: [], root: {} };
const item = { uid: 'item-1', type: 'http-request', request: { auth: { mode: 'none' } } };

const renderTimeline = (props) => render(
  <ThemeProvider>
    <Timeline collection={collection} item={item} {...props} />
  </ThemeProvider>
);

describe('Timeline', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const scrollTo = (wrapper, scrollTop) => {
    wrapper.scrollTop = scrollTop;
    fireEvent.scroll(wrapper);
  };

  it('loads more stored entries when the timeline is scrolled near the bottom', () => {
    const loadMoreStoredRows = jest.fn();
    const { container } = renderTimeline({ hasMoreStoredRows: true, loadMoreStoredRows });
    const wrapper = container.firstChild;
    Object.defineProperty(wrapper, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(wrapper, 'clientHeight', { configurable: true, value: 400 });
    loadMoreStoredRows.mockClear();

    scrollTo(wrapper, 900);
    expect(loadMoreStoredRows).not.toHaveBeenCalled();

    scrollTo(wrapper, 1500);
    expect(loadMoreStoredRows).toHaveBeenCalledTimes(1);
  });

  it('has nothing to load when every stored entry is listed', () => {
    const loadMoreStoredRows = jest.fn();
    const { container } = renderTimeline({ hasMoreStoredRows: false, loadMoreStoredRows });

    scrollTo(container.firstChild, 0);

    expect(loadMoreStoredRows).not.toHaveBeenCalled();
  });
});
