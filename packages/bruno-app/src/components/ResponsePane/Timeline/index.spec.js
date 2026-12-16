import React from 'react';
import { render, screen } from '@testing-library/react';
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
  let observers;

  beforeEach(() => {
    localStorage.clear();
    observers = [];
    window.IntersectionObserver = jest.fn((callback) => {
      const observer = { callback, observe: jest.fn(), disconnect: jest.fn() };
      observers.push(observer);
      return observer;
    });
  });

  afterEach(() => {
    delete window.IntersectionObserver;
  });

  it('loads more stored entries when the end of the timeline comes into view', () => {
    const loadMoreStoredRows = jest.fn();
    renderTimeline({ hasMoreStoredRows: true, loadMoreStoredRows });

    expect(screen.getByTestId('timeline-load-more')).toBeInTheDocument();
    observers.at(-1).callback([{ isIntersecting: true }]);

    expect(loadMoreStoredRows).toHaveBeenCalledTimes(1);
  });

  it('has nothing to load when every stored entry is listed', () => {
    renderTimeline({ hasMoreStoredRows: false, loadMoreStoredRows: jest.fn() });

    expect(screen.queryByTestId('timeline-load-more')).not.toBeInTheDocument();
    expect(window.IntersectionObserver).not.toHaveBeenCalled();
  });
});
