import {
  DEFAULT_MOCK_SERVER_PORT,
  MOCK_SERVER_DELAY_MAX_MS,
  getMockServerDelayError,
  resolveMockServerStartPayload,
  getMockServerNameError,
  getMockServerPortError,
  getMockServerPortRangeError,
  isMockServerRelatedTab,
  isMockServerNameTaken,
  isMockServerPortTaken,
  openMockServerDashboard,
  suggestNextMockServerPort
} from './mock-server-instances';
import { normalizeMockTabType } from './mock-tab-type';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import * as workspaceActions from 'providers/ReduxStore/slices/workspaces/actions';

describe('mock server tab helpers', () => {
  it('normalizes legacy mock-server-dashboard and mocker tab types to mock-server', () => {
    expect(normalizeMockTabType('mock-server-dashboard')).toBe('mock-server');
    expect(normalizeMockTabType('mocker')).toBe('mock-server');
    expect(normalizeMockTabType('mock-server')).toBe('mock-server');
    expect(normalizeMockTabType('mock-response')).toBe('mock-response');
  });

  it('matches mock-server and mock-response tabs for the same mock server', () => {
    expect(isMockServerRelatedTab({ type: 'mock-server', mockServerUid: 'mock-1' }, 'mock-1')).toBe(true);
    expect(isMockServerRelatedTab({ type: 'mocker', mockServerUid: 'mock-1' }, 'mock-1')).toBe(true);
    expect(isMockServerRelatedTab({ type: 'mock-server-dashboard', mockServerUid: 'mock-1' }, 'mock-1')).toBe(true);
    expect(isMockServerRelatedTab({ type: 'mock-response', mockServerUid: 'mock-1' }, 'mock-1')).toBe(true);
    expect(isMockServerRelatedTab({ type: 'mock-response', mockServerUid: 'mock-2' }, 'mock-1')).toBe(false);
  });
});

describe('suggestNextMockServerPort', () => {
  it('returns the default port when no instances exist', () => {
    expect(suggestNextMockServerPort([])).toBe(DEFAULT_MOCK_SERVER_PORT);
  });

  it('returns the next port when the default is already assigned', () => {
    const instances = [{ uid: 'a', port: DEFAULT_MOCK_SERVER_PORT }];
    expect(suggestNextMockServerPort(instances)).toBe(DEFAULT_MOCK_SERVER_PORT + 1);
  });

  it('skips multiple assigned ports', () => {
    const instances = [
      { uid: 'a', port: 4000 },
      { uid: 'b', port: 4001 }
    ];
    expect(suggestNextMockServerPort(instances)).toBe(4002);
  });

  it('ignores the excluded instance when editing', () => {
    const instances = [{ uid: 'a', port: 4000 }];
    expect(suggestNextMockServerPort(instances, { excludeUid: 'a' })).toBe(4000);
  });
});

describe('mock server instance validation helpers', () => {
  const instances = [
    { uid: 'a', name: 'Shop Mock', port: 4000 },
    { uid: 'b', name: 'Auth Mock', port: 4001 }
  ];

  it('detects duplicate mock server names', () => {
    expect(isMockServerNameTaken(instances, 'Shop Mock')).toBe(true);
    expect(isMockServerNameTaken(instances, 'shop mock')).toBe(true);
    expect(isMockServerNameTaken(instances, 'Shop Mock', 'a')).toBe(false);
    expect(isMockServerNameTaken(instances, 'Checkout Mock')).toBe(false);
  });

  it('detects duplicate mock server ports', () => {
    expect(isMockServerPortTaken(instances, 4000)).toBe(true);
    expect(isMockServerPortTaken(instances, 4000, 'a')).toBe(false);
    expect(isMockServerPortTaken(instances, 4010)).toBe(false);
  });
});

describe('getMockServerPortRangeError', () => {
  it('rejects empty port values', () => {
    expect(getMockServerPortRangeError('')).toBe('Port is required');
    expect(getMockServerPortRangeError(null)).toBe('Port is required');
  });

  it('rejects non-integer ports', () => {
    expect(getMockServerPortRangeError(4000.5)).toBe('Port must be a whole number');
  });

  it('rejects ports below 1', () => {
    expect(getMockServerPortRangeError(0)).toBe('Port must be at least 1');
  });

  it('rejects ports above 65535', () => {
    expect(getMockServerPortRangeError(65536)).toBe('Port must be 65535 or less');
  });

  it('accepts ports in range', () => {
    expect(getMockServerPortRangeError(1)).toBeNull();
    expect(getMockServerPortRangeError(65535)).toBeNull();
    expect(getMockServerPortRangeError(4000)).toBeNull();
    expect(getMockServerPortRangeError(' 8080 ')).toBeNull();
  });

  it('treats whitespace-only values as missing rather than out of range', () => {
    expect(getMockServerPortRangeError('   ')).toBe('Port is required');
  });

  it('rejects negative ports', () => {
    expect(getMockServerPortRangeError(-1)).toBe('Port must be at least 1');
  });
});

describe('getMockServerPortError', () => {
  it('returns null when the port is available', () => {
    expect(getMockServerPortError({ available: true }, 4000)).toBeNull();
  });

  it('reports ports held by another process', () => {
    expect(getMockServerPortError({ available: false, reason: 'system' }, 4000))
      .toBe('Port 4000 is already in use on this system.');
  });

  it('reports ports held by another mock server', () => {
    expect(getMockServerPortError({ available: false, reason: 'bruno' }, 4000))
      .toBe('Port 4000 is already used by another mock server in Bruno.');
  });
});

describe('openMockServerDashboard', () => {
  const instance = { uid: 'ms-1', name: 'Pets', collectionUid: 'col-1' };

  const stateWith = (workspace) => () => ({
    workspaces: {
      activeWorkspaceUid: workspace ? workspace.uid : 'missing',
      workspaces: workspace ? [workspace] : []
    }
  });

  const dispatchThunks = (dispatch, getState) => jest.fn((action) => (
    typeof action === 'function' ? action(dispatch, getState) : action
  ));

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens the tab on the workspace scratch collection', async () => {
    const getState = stateWith({ uid: 'ws-1', scratchCollectionUid: 'scratch-1' });
    const dispatch = jest.fn();

    await openMockServerDashboard(instance)(dispatch, getState);

    expect(dispatch).toHaveBeenCalledWith(addTab({
      uid: 'ms-1',
      collectionUid: 'scratch-1',
      mockServerUid: 'ms-1',
      tabName: 'Pets',
      type: 'mock-server'
    }));
  });

  it('does nothing when no workspace is active', async () => {
    const dispatch = jest.fn();

    await openMockServerDashboard(instance)(dispatch, stateWith(null));

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('mounts the scratch collection when the workspace has none', async () => {
    const getState = stateWith({ uid: 'ws-1' });
    const dispatch = dispatchThunks(jest.fn(), getState);
    jest.spyOn(workspaceActions, 'mountScratchCollection').mockImplementation(
      () => () => Promise.resolve({ uid: 'scratch-mounted' })
    );

    await openMockServerDashboard(instance)(dispatch, getState);

    expect(workspaceActions.mountScratchCollection).toHaveBeenCalledWith('ws-1');
    expect(dispatch).toHaveBeenCalledWith(addTab(expect.objectContaining({
      collectionUid: 'scratch-mounted',
      type: 'mock-server'
    })));
  });

  it('does not open a tab when the scratch collection cannot be mounted', async () => {
    const getState = stateWith({ uid: 'ws-1' });
    const dispatch = dispatchThunks(jest.fn(), getState);
    jest.spyOn(workspaceActions, 'mountScratchCollection').mockImplementation(
      () => () => Promise.resolve(null)
    );

    await openMockServerDashboard(instance)(dispatch, getState);

    expect(dispatch.mock.calls.some(([action]) => action?.payload?.type === 'mock-server')).toBe(false);
  });
});

describe('mock server name validation', () => {
  it('follows collection-name rules: any characters are allowed', () => {
    expect(getMockServerNameError('Shop Mock')).toBe('');
    expect(getMockServerNameError('mock-1')).toBe('');
    expect(getMockServerNameError('12345')).toBe('');
    expect(getMockServerNameError('!@££@!£@!')).toBe('');
    expect(getMockServerNameError('Dog / Cat: API? *v2*')).toBe('');
  });

  it('rejects empty and over-long names', () => {
    expect(getMockServerNameError('')).toBe('Name is required');
    expect(getMockServerNameError('   ')).toBe('Name is required');
    expect(getMockServerNameError(null)).toBe('Name is required');
    expect(getMockServerNameError('a'.repeat(256))).toBe('Must be 255 characters or less');
    expect(getMockServerNameError('a'.repeat(255))).toBe('');
  });
});

describe('getMockServerDelayError', () => {
  it('accepts empty input and whole numbers within range', () => {
    expect(getMockServerDelayError('')).toBe('');
    expect(getMockServerDelayError(null)).toBe('');
    expect(getMockServerDelayError(0)).toBe('');
    expect(getMockServerDelayError('1000')).toBe('');
    expect(getMockServerDelayError(MOCK_SERVER_DELAY_MAX_MS)).toBe('');
  });

  it('rejects decimals, negatives and non-numeric values', () => {
    expect(getMockServerDelayError(1.5)).toBe('Delay must be a whole number of milliseconds');
    expect(getMockServerDelayError(-100)).toBe('Delay must be a whole number of milliseconds');
    expect(getMockServerDelayError('abc')).toBe('Delay must be a whole number of milliseconds');
    expect(getMockServerDelayError(1e21)).toBe('Delay must be a whole number of milliseconds');
  });

  it('rejects delays above the maximum', () => {
    expect(getMockServerDelayError(MOCK_SERVER_DELAY_MAX_MS + 1)).toBe(`Delay must be ${MOCK_SERVER_DELAY_MAX_MS} ms or less`);
    expect(getMockServerDelayError('99999999999999999999')).toBe(`Delay must be ${MOCK_SERVER_DELAY_MAX_MS} ms or less`);
  });
});

describe('resolveMockServerStartPayload delay', () => {
  const instance = { uid: 'ms-1', name: 'Standalone', sourceType: 'manual', port: 4000 };

  it('passes a valid delay through as a number', () => {
    const payload = resolveMockServerStartPayload({ ...instance, globalDelay: '1000' }, { workspacePath: '/ws' });
    expect(payload.globalDelay).toBe(1000);
  });

  it('refuses to start with a delay above the maximum', () => {
    expect(() => resolveMockServerStartPayload({ ...instance, globalDelay: 60000 }, { workspacePath: '/ws' }))
      .toThrow(`Delay must be ${MOCK_SERVER_DELAY_MAX_MS} ms or less`);
  });
});
