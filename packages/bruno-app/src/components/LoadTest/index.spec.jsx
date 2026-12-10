import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import loadTestsReducer, { loadTestStarting, loadTestEventReceived } from 'providers/ReduxStore/slices/load-tests';
import LoadTest from './index';

const mockStartLoadTest = jest.fn();
const mockStopLoadTest = jest.fn();
const mockExportLoadTestReport = jest.fn();
jest.mock('providers/ReduxStore/slices/load-tests-actions', () => ({
  startLoadTest: (...args) => mockStartLoadTest(...args),
  stopLoadTest: (...args) => mockStopLoadTest(...args),
  exportLoadTestReport: (...args) => mockExportLoadTestReport(...args)
}));

jest.mock('ui/MenuDropdown', () => ({ items, children, header, 'data-testid': testId = 'menu-dropdown' }) => (
  <div>
    {children}
    {header}
    {items.filter((item) => item.type !== 'label').map((item) => (
      <button key={item.id} type="button" onClick={item.onClick} data-testid={`${testId}-${String(item.id).toLowerCase()}`}>{item.label}</button>
    ))}
  </div>
));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() }
}));

const collection = {
  uid: 'col-1',
  name: 'Shop',
  items: [
    { uid: 'req-1', name: 'login', type: 'http-request' },
    { uid: 'folder-1', name: 'users', type: 'folder', items: [{ uid: 'req-2', name: 'list users', type: 'http-request' }] }
  ]
};

const report = {
  mode: 'scenario',
  durationSec: 10,
  stoppedEarly: false,
  workers: { count: 2, crashed: 0 },
  totals: {
    count: 200, rps: 20, failed: 2, errorRate: 0.01, checksFailed: 0, iterationsStarted: 100, iterationsCompleted: 100, droppedStarts: 0,
    latency: { p50: 40, p95: 120, p99: 180, max: 220 }
  },
  byRequest: [
    {
      name: 'login', count: 100, rps: 10, failed: 3, errorRate: 0.03, httpErrors: 2, transportErrors: 1, scriptErrors: 0, checksFailed: 0,
      statuses: { 200: 98, 500: 2 }, latency: { p50: 40, p95: 120, p99: 180, max: 220 },
      errors: [{ message: 'HTTP: 500 Internal Server Error', count: 2 }, { message: 'Transport: ECONNRESET socket hang up', count: 1 }]
    }
  ],
  virtualUsers: { configured: 25, peakActive: 25, started: 25, iterationsPerUser: { min: 14, avg: 14.6, max: 15 } },
  throughputCheck: { users: 25, requestsPerIteration: 1, meanIterationMs: 315, thinkTimeMs: 1000, expectedRps: 19, observedRps: 18.9, ratio: 0.99 },
  machine: { peakCpuPercent: 37.4, peakMemoryMb: 210, cores: 10 },
  timeline: [
    { second: 0, rps: 20, activeVirtualUsers: 25, errorRate: 0, latency: { mean: 50, p50: 40, p90: 100, p95: 120, p99: 180, max: 220 }, byRequest: { login: { rps: 20, errorRate: 0, latency: { mean: 50, p50: 40, p90: 100, p95: 120, p99: 180, max: 220 } } } },
    { second: 1, rps: 18, activeVirtualUsers: 25, errorRate: 0.05, latency: { mean: 60, p50: 45, p90: 110, p95: 130, p99: 190, max: 240 }, byRequest: { login: { rps: 18, errorRate: 0.05, latency: { mean: 60, p50: 45, p90: 110, p95: 130, p99: 190, max: 240 } } } }
  ],
  thresholds: [
    { metric: 'p95', op: '<', value: 500, actual: 120, passed: true },
    { metric: 'errorRate', op: '<', value: 0.005, actual: 0.01, passed: false }
  ],
  warnings: ['This machine was saturated during the run.']
};

let store;

const createStore = () => {
  const slice = createSlice({ name: 'collections', initialState: { collections: [] }, reducers: {} });
  return configureStore({ reducer: { collections: slice.reducer, loadTests: loadTestsReducer } });
};

const renderLoadTest = () => render(
  <Provider store={store}>
    <ThemeProvider>
      <DndProvider backend={HTML5Backend}>
        <LoadTest collection={collection} />
      </DndProvider>
    </ThemeProvider>
  </Provider>
);

const choose = (testId, value) => fireEvent.click(screen.getByTestId(`${testId}-${String(value).toLowerCase()}`));

const emitLoadTestEvent = (event) => store.dispatch(loadTestEventReceived(event));

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({ matches: false, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn() }))
  });
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() }
  });
});

beforeEach(() => {
  mockStartLoadTest.mockReset();
  mockStopLoadTest.mockReset();
  mockStartLoadTest.mockImplementation(({ collectionUid }) => (dispatch) => {
    dispatch(loadTestStarting({ collectionUid, runUid: 'run-1' }));
    return Promise.resolve({ runUid: 'run-1', mode: 'scenario', items: ['login', 'list users'] });
  });
  mockStopLoadTest.mockReturnValue(() => Promise.resolve());
  mockExportLoadTestReport.mockReset();
  mockExportLoadTestReport.mockReturnValue(() => Promise.resolve({ filePath: '/tmp/report.csv' }));
  store = createStore();
  window.ipcRenderer = {
    invoke: jest.fn(),
    send: jest.fn(),
    on: jest.fn(() => jest.fn())
  };
});

describe('LoadTest', () => {
  it('starts a run with the requests in order, the profile and the thresholds', async () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '50' } });
    fireEvent.click(screen.getByTestId('load-test-start'));

    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const { config, itemUids } = mockStartLoadTest.mock.calls[0][0];
    // Collection order: folders first, then requests.
    expect(itemUids).toEqual(['req-2', 'req-1']);
    expect(config.mode).toBe('scenario');
    expect(config.profile).toEqual({ type: 'fixed', vus: 50, durationSec: 120 });
    expect(config.setupItemUids).toEqual([]);
    expect(config.thresholds).toEqual([
      { metric: 'p95', op: '<', value: 500 },
      { metric: 'errorRate', op: '<', value: 0.01 }
    ]);
  });

  it('has no fixed cap on virtual users', async () => {
    renderLoadTest();
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '5000' } });
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile.vus).toBe(5000);
  });

  it('lists requests like the Runner and turns scripts off (Quick mode)', async () => {
    renderLoadTest();
    const rowOrder = () => screen.getAllByTestId(/^load-test-row-/).map((row) => row.dataset.testid);
    expect(rowOrder()).toEqual(['load-test-row-req-2', 'load-test-row-req-1']);
    fireEvent.click(screen.getByTestId('load-test-toggle-all'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('0 of 2 selected');
    expect(screen.getByTestId('load-test-toggle-all')).toHaveTextContent('Select All');
    fireEvent.click(screen.getByTestId('load-test-reset-order'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('2 of 2 selected');
    expect(screen.getByTestId('load-test-toggle-all')).toHaveTextContent('Deselect All');

    fireEvent.click(screen.getByTestId('load-test-scripts'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].itemUids).toEqual(['req-2', 'req-1']);
    expect(mockStartLoadTest.mock.calls[0][0].config.mode).toBe('quick');
  });
  it('builds Ramp up, Spike and Peak shapes from draggable markers', async () => {
    renderLoadTest();
    choose('load-test-profile', 'peak');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(4);
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('decrease to 5 over 30 seconds, then maintain 5 for 20 seconds');
    choose('load-test-profile', 'spike');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(3);
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('spike to 20 over 10 seconds, drop to 5 over 10 seconds');

    choose('load-test-profile', 'ramp');
    expect(screen.getAllByTestId(/^load-test-marker-/)).toHaveLength(2);
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '100' } });
    fireEvent.change(screen.getByTestId('load-test-base-vus'), { target: { value: '10' } });
    fireEvent.change(screen.getByTestId('load-test-duration'), { target: { value: '1' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('10 virtual users run for 15 seconds, ramp up to 100 over 15 seconds, then maintain 100 for 30 seconds');

    // Arrow keys move a marker: Shift+Right moves "ramp-up end" 10 seconds later.
    fireEvent.keyDown(screen.getByTestId('load-test-marker-1'), { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('ramp up to 100 over 25 seconds, then maintain 100 for 20 seconds');
    // A marker can't pass its neighbour.
    for (let step = 0; step < 5; step += 1) fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('run for 40 seconds, ramp up to 100 over 0 seconds');
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(screen.getByTestId('load-test-marker-0'), { key: 'ArrowLeft', shiftKey: true });

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({
      type: 'ramp',
      stages: [{ durationSec: 0, target: 10 }, { durationSec: 10, target: 10 }, { durationSec: 30, target: 100 }, { durationSec: 20, target: 100 }]
    });
  });
  it('adds setup and teardown requests', async () => {
    renderLoadTest();
    choose('load-test-add-setup', 'req-1');
    expect(screen.getByTestId('load-test-setup')).toHaveTextContent('login');
    choose('load-test-add-teardown', 'req-2');
    choose('load-test-setup-scope', 'user');
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('setup runs once per user first');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const { config } = mockStartLoadTest.mock.calls[0][0];
    expect(config).toMatchObject({ setupItemUids: ['req-1'], teardownItemUids: ['req-2'], setupScope: 'user' });
  });

  it('shows live progress and the final report', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());

    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'progress',
        elapsedSec: 3,
        durationSec: 60,
        activeVirtualUsers: 25,
        totals: { count: 42, rps: 14, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 90 } },
        latest: { second: 2, rps: 14, p95: 90 },
        warnings: []
      });
    });
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('42');
    expect(screen.getByTestId('load-test-stop')).toBeInTheDocument();

    act(() => {
      emitLoadTestEvent({ runUid: 'other-run', type: 'complete', report: { ...report, totals: { ...report.totals, count: 999 } } });
      emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report });
    });
    expect(screen.getByTestId('load-test-status')).toHaveTextContent('Finished');
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('200');
    expect(screen.getByTestId('load-test-rps')).toHaveTextContent('20.00');
    expect(screen.getByTestId('load-test-p95')).toHaveTextContent('120 ms');
    expect(screen.getByTestId('load-test-error-rate')).toHaveTextContent('1.00');
    expect(screen.getByTestId('load-test-failure-rate')).toHaveTextContent('0.00');
    expect(screen.getByTestId('load-test-threshold-p95')).toHaveTextContent('✓');
    expect(screen.getByTestId('load-test-threshold-errorRate')).toHaveTextContent('✗');
    // The machine banner replaces the old saturation warning line (CPU 37% here, under 80%, no saturated seconds).
    expect(screen.queryByTestId('load-test-machine-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-active-users')).toHaveTextContent('25');
    expect(screen.getByTestId('load-test-cpu')).toHaveTextContent('37.4 %');
    expect(screen.queryByTestId('load-test-report')).not.toBeInTheDocument();
    const loginRow = screen.getByTestId('load-test-request-row-login');
    expect(loginRow).toHaveTextContent('100');
    expect(loginRow.querySelector('[data-testid="load-test-cell-errorRate"]')).toHaveTextContent('3.00');
    expect(loginRow.querySelector('[data-testid="load-test-cell-errorRate"]')).toHaveClass('cell-error');
    expect(loginRow.querySelector('[data-testid="load-test-cell-failureRate"]')).toHaveClass('text-pass');
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toHaveTextContent('180');
    expect(screen.getByTestId('load-test-request-table')).toHaveTextContent('Performance details for total duration');
    fireEvent.click(screen.getByTestId('load-test-columns-p99'));
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toBeNull();
    fireEvent.click(screen.getByTestId('load-test-columns-p99'));
    expect(loginRow.querySelector('[data-testid="load-test-cell-p99"]')).toHaveTextContent('180');

    // One chart: requests/s, response time, error %, users on by default; CPU and memory off.
    expect(screen.getByTestId('load-test-series-rps')).toBeInTheDocument();
    expect(screen.getByTestId('load-test-series-latency')).toBeInTheDocument();
    expect(screen.getByTestId('load-test-series-errors')).toBeInTheDocument();
    expect(screen.queryByTestId('load-test-series-cpu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-legend-cpu'));
    expect(screen.getByTestId('load-test-series-cpu')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-legend-rps'));
    expect(screen.queryByTestId('load-test-series-rps')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-legend-latency')).toHaveTextContent('Avg. response');
    choose('load-test-chart-metric', 'p99');
    expect(screen.getByTestId('load-test-legend-latency')).toHaveTextContent('99th percentile');
    fireEvent.click(screen.getByTestId('load-test-chart-reset'));
    expect(screen.getByTestId('load-test-legend-latency')).toHaveTextContent('Avg. response');
    expect(screen.getByTestId('load-test-series-rps')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('load-test-chart-table-toggle'));
    expect(screen.getByTestId('load-test-chart-table')).toHaveTextContent('5');
    expect(screen.getByTestId('load-test-start')).toBeInTheDocument();
  });

  it('warns at the top when this machine\'s CPU peaks above 80%, ignoring startup', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const point = (second, cpuPercent) => ({ second, rps: 10, activeVirtualUsers: 5, errorRate: 0, latency: { mean: 50 }, machine: { cpuPercent, memoryPercent: 20 } });
    const progress = (latest) => ({ runUid: 'run-1', type: 'progress', elapsedSec: latest.second + 1, durationSec: 60, activeVirtualUsers: 5, totals: { count: 10, rps: 10, errorRate: 0, latency: {} }, machine: { peakCpuPercent: 95, peakMemoryPercent: 20 }, latest, warnings: [] });
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent(progress(point(0, 95))); // startup spike: ignored
      emitLoadTestEvent(progress(point(3, 40)));
    });
    expect(screen.queryByTestId('load-test-machine-banner')).not.toBeInTheDocument();
    act(() => emitLoadTestEvent(progress(point(4, 83))));
    expect(screen.getByTestId('load-test-machine-banner')).toHaveTextContent('CPU peaked at 83.0%.');
    expect(screen.getByTestId('load-test-cpu').querySelector('.summary-value')).toHaveClass('warning');
    fireEvent.click(screen.getByTestId('load-test-banner-stop'));
    expect(mockStopLoadTest).toHaveBeenCalledWith('run-1');
  });

  it('splits users into groups, each with its own requests and setup', async () => {
    renderLoadTest();
    // One group by default: nothing changes until a group is added.
    expect(screen.queryByTestId('load-test-group-share')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('load-test-add-group'));

    // The new group starts with nothing selected and shares split evenly.
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('0 of 2 selected');
    expect(screen.getByTestId('load-test-group-share')).toHaveValue(50);
    fireEvent.change(screen.getByTestId('load-test-group-name'), { target: { value: 'Buyers' } });
    fireEvent.click(screen.getByTestId('load-test-request-req-1'));
    choose('load-test-add-setup', 'req-1');
    fireEvent.change(screen.getByTestId('load-test-group-share'), { target: { value: '30' } });
    expect(screen.getByTestId('load-test-share-warning')).toHaveTextContent('Shares add up to 80%');
    fireEvent.click(screen.getByTestId('load-test-start'));
    expect(mockStartLoadTest).not.toHaveBeenCalled();

    // First group: rename, set the remaining share.
    const tabs = screen.getAllByTestId(/^load-test-group-tab-/);
    fireEvent.click(tabs[0]);
    expect(screen.getByTestId('load-test-group-name')).toHaveValue('Group 1');
    fireEvent.change(screen.getByTestId('load-test-group-name'), { target: { value: 'Browsers' } });
    fireEvent.change(screen.getByTestId('load-test-group-share'), { target: { value: '70' } });
    expect(screen.queryByTestId('load-test-share-warning')).not.toBeInTheDocument();
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('Groups: Browsers 70% (list users → login); Buyers 30% (login).');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const { config, itemUids } = mockStartLoadTest.mock.calls[0][0];
    expect(itemUids).toEqual(['req-2', 'req-1']);
    expect(config.groups).toEqual([
      expect.objectContaining({ name: 'Browsers', share: 70, itemUids: ['req-2', 'req-1'], setupItemUids: [] }),
      expect.objectContaining({ name: 'Buyers', share: 30, itemUids: ['req-1'], setupItemUids: ['req-1'], setupScope: 'test' })
    ]);
  });

  it('shows grouped rows with a subtotal per group', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    const row = (name, group, count, errorRate) => ({ ...report.byRequest[0], name: `${group} · ${name}`, group, count, rps: count / 10, errorRate });
    act(() => {
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'complete',
        report: { ...report, byRequest: [row('login', 'Browsers', 70, 0), row('browse', 'Browsers', 70, 0), row('pay', 'Buyers', 30, 0.1)] }
      });
    });
    expect(screen.getByTestId('load-test-group-row-Browsers')).toHaveTextContent('140');
    expect(screen.getByTestId('load-test-group-row-Buyers').querySelector('.cell-error')).toHaveTextContent('10.00');
    expect(screen.getByTestId('load-test-request-row-Buyers · pay')).toHaveTextContent('pay');
    expect(screen.getByTestId('load-test-request-row-Buyers · pay')).not.toHaveTextContent('Buyers');
  });

  it('keeps the run and its settings when the tab is closed and reopened', async () => {
    const { unmount } = renderLoadTest();
    fireEvent.change(screen.getByTestId('load-test-vus'), { target: { value: '40' } });
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    unmount();

    // Events keep arriving while the tab is closed.
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'progress',
        elapsedSec: 5,
        durationSec: 60,
        activeVirtualUsers: 40,
        totals: { count: 77, rps: 15, failed: 0, errorRate: 0, checksFailed: 0, latency: { p95: 80 } },
        latest: { second: 4, rps: 15, p95: 80, activeVirtualUsers: 40 },
        warnings: []
      });
    });

    renderLoadTest();
    expect(screen.getByTestId('load-test-vus')).toHaveValue(40);
    expect(screen.getByTestId('load-test-status')).toHaveTextContent('Running');
    expect(screen.getByTestId('load-test-requests')).toHaveTextContent('77');
    expect(screen.getByTestId('load-test-stop')).toBeInTheDocument();
  });

  it('reports a burst that finishes within a second', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());

    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'started' });
      emitLoadTestEvent({
        runUid: 'run-1',
        type: 'complete',
        report: {
          ...report,
          durationSec: 0.52,
          profile: { type: 'burst', vus: 10 },
          virtualUsers: { configured: 10, peakActive: 10, started: 10, iterationsPerUser: { min: 1, avg: 1, max: 1 } },
          throughputCheck: null,
          burst: { users: 10, firstStartMs: 2, lastStartMs: 6, startSpreadMs: 4 },
          timeline: [report.timeline[0]]
        }
      });
    });

    expect(screen.getByTestId('load-test-active-users')).toHaveTextContent('10 users at peak');
    expect(screen.getByTestId('load-test-start-spread')).toHaveTextContent('within 4 ms');
    expect(screen.getByTestId('load-test-elapsed')).toHaveTextContent('0.5 s');
    expect(screen.getByTestId('load-test-charts-too-short')).toBeInTheDocument();
  });

  it('sends a set number of requests per second instead of users', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-load-by-rate'));
    expect(screen.queryByTestId('load-test-vus')).not.toBeInTheDocument();
    expect(screen.queryByTestId('load-test-think-time')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('load-test-rps-target'), { target: { value: '500' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('500 requests per second for 2 minutes.');
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('250 runs of 2 requests per second at the top');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({
      type: 'arrival-rate',
      stages: [{ durationSec: 0, target: 500 }, { durationSec: 120, target: 500 }],
      maxVUs: 10000
    });
    expect(mockStartLoadTest.mock.calls[0][0].config.thinkTimeMs).toBe(0);
  });

  it('shapes the request rate with the load profile', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-load-by-rate'));
    choose('load-test-profile', 'ramp');
    fireEvent.change(screen.getByTestId('load-test-rps-target'), { target: { value: '1000' } });
    fireEvent.change(screen.getByTestId('load-test-base-rps'), { target: { value: '100' } });
    expect(screen.getByTestId('load-test-plan')).toHaveTextContent('100 requests per second for 30 seconds, ramp up to 1,000 over 30 seconds');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.profile.stages).toEqual([
      { durationSec: 0, target: 100 },
      { durationSec: 30, target: 100 },
      { durationSec: 30, target: 1000 },
      { durationSec: 60, target: 1000 }
    ]);
  });

  it('offers shared script sandboxes in Safe Mode, off by default, with what might break', async () => {
    renderLoadTest();
    expect(screen.getByTestId('load-test-shared-sandbox-toggle')).not.toBeChecked();
    expect(screen.getByTestId('load-test-shared-sandbox-risks')).toHaveTextContent('carry over to later scripts');

    fireEvent.click(screen.getByTestId('load-test-shared-sandbox-toggle'));
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.sharedSandbox).toBe(true);

    // Without scripts there is nothing to share.
    fireEvent.click(screen.getByTestId('load-test-scripts'));
    expect(screen.queryByTestId('load-test-shared-sandbox')).not.toBeInTheDocument();
  });

  it('limits the workers a run may use', async () => {
    renderLoadTest();
    choose('load-test-workers', '1');
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].config.maxWorkers).toBe(1);
  });

  it('sends only the requests left ticked', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-request-req-1'));
    expect(screen.getByTestId('load-test-selected-count')).toHaveTextContent('1 of 2 selected');

    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    expect(mockStartLoadTest.mock.calls[0][0].itemUids).toEqual(['req-2']);
    expect(mockStartLoadTest.mock.calls[0][0].config.profile).toEqual({ type: 'fixed', vus: 20, durationSec: 120 });
  });

  it('exports the finished run from the Export menu', async () => {
    renderLoadTest();
    fireEvent.click(screen.getByTestId('load-test-start'));
    await waitFor(() => expect(mockStartLoadTest).toHaveBeenCalled());
    act(() => {
      emitLoadTestEvent({ runUid: 'run-1', type: 'complete', report: { ...report, startedAt: Date.UTC(2026, 10, 17, 9, 30, 0) } });
    });

    choose('load-test-export', 'csv-requests');
    await waitFor(() => expect(mockExportLoadTestReport).toHaveBeenCalled());
    const exported = mockExportLoadTestReport.mock.calls[0][0];
    expect(exported.extension).toBe('csv');
    expect(exported.fileName).toBe('load-test-shop-2026-11-17-09-30-00-requests');
    expect(exported.content.split('\r\n')[1].startsWith('login,100,')).toBe(true);

    choose('load-test-export', 'pdf');
    await waitFor(() => expect(mockExportLoadTestReport).toHaveBeenCalledTimes(2));
    expect(mockExportLoadTestReport.mock.calls[1][0].content).toContain('<!doctype html>');
  });
});
