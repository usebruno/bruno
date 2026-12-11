import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import { ThemeProvider } from 'providers/Theme';
import MockServerDashboard from './index';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn()
}));

jest.mock('providers/ReduxStore/slices/mock-server/index', () => ({
  startMockServer: jest.fn(),
  stopMockServer: jest.fn(),
  refreshMockRoutes: jest.fn(),
  loadMockResponses: jest.fn(),
  syncMockServerState: jest.fn(() => ({ type: 'noop' }))
}));

jest.mock('utils/mock-server/mock-server-instances', () => ({
  ...jest.requireActual('utils/mock-server/mock-server-instances'),
  checkMockServerPortAvailable: jest.fn(() => Promise.resolve({ available: true }))
}));

jest.mock('./RouteTable', () => () => null);
jest.mock('./RequestLog', () => () => null);
jest.mock('components/MockServer/MockResponse/MockResponsesList', () => () => null);
jest.mock('components/MockServer/DeleteMockServerModal', () => () => null);
jest.mock('components/MockServer/CreateMockServerModal', () => () => <div data-testid="settings-modal" />);

const INSTANCE = { uid: 'mock-1', name: 'Users API', port: 4010, globalDelay: 1000 };

const STATE = {
  apiSpec: { apiSpecs: [] },
  workspaces: { workspaces: [], activeWorkspaceUid: null },
  mockServer: { instances: [INSTANCE], mockResponses: {}, servers: {}, requestLogs: {} },
  tabs: { tabs: [] }
};

describe('MockServerDashboard delay field', () => {
  beforeEach(() => {
    useDispatch.mockReturnValue(jest.fn());
    useSelector.mockImplementation((selector) => selector(STATE));
  });

  it('drops an invalid unsaved delay when Settings opens, so the saved delay shows again', async () => {
    render(
      <ThemeProvider>
        <MockServerDashboard instance={INSTANCE} />
      </ThemeProvider>
    );
    // let the mount-time port check settle
    await act(async () => {});

    const delayInput = screen.getByTestId('mock-server-delay-input');
    fireEvent.change(delayInput, { target: { value: '20001' } });
    fireEvent.blur(delayInput);
    expect(screen.getByTestId('mock-server-delay-error')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mock-server-settings-btn'));

    expect(screen.getByTestId('settings-modal')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-server-delay-error')).not.toBeInTheDocument();
    expect(delayInput).toHaveValue(1000);
  });
});
