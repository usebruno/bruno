import { renderHook, act } from '@testing-library/react';

let mockDispatch;
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch
}));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  loadGrpcMethodsFromReflection: jest.fn((item, uid, url) => ({
    type: 'MOCK/loadGrpcMethodsFromReflection',
    item,
    uid,
    url
  }))
}));

const { loadGrpcMethodsFromReflection } = require('providers/ReduxStore/slices/collections/actions');
const useReflectionManagement = require('./index').default;

const CACHE_KEY = 'bruno.grpc.reflectionCache';

const makeItem = (url) => ({
  uid: 'item-1',
  type: 'grpc-request',
  request: {
    url,
    method: '',
    methodType: '',
    params: [],
    headers: [],
    body: { mode: 'grpc', grpc: [] },
    vars: { req: [], res: [] }
  }
});

const makeCollection = ({ activeEnvUid, envs = [] } = {}) => ({
  uid: 'coll-1',
  activeEnvironmentUid: activeEnvUid,
  environments: envs,
  items: [makeItem('{{host}}')],
  globalEnvironmentVariables: {},
  processEnvVariables: {},
  runtimeVariables: {},
  promptVariables: {},
  workspaceProcessEnvVariables: {},
  globalEnvSecrets: []
});

const envWithHost = (uid, hostValue) => ({
  uid,
  name: uid,
  variables: [{ name: 'host', value: hostValue, enabled: true }]
});

describe('useReflectionManagement', () => {
  beforeEach(() => {
    mockDispatch = jest.fn();
    localStorage.clear();
  });

  it('dispatches the interpolated URL, not the raw template', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', 'grpc://server-a:9000')]
    });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/M' }], error: null });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    await act(async () => {
      await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(loadGrpcMethodsFromReflection).toHaveBeenCalledTimes(1);
    expect(loadGrpcMethodsFromReflection).toHaveBeenCalledWith(item, 'coll-1', 'grpc://server-a:9000');
  });

  it('keeps the same raw URL in separate cache slots per environment', async () => {
    const item = makeItem('{{host}}');
    const envs = [
      envWithHost('env-a', 'grpc://server-a:9000'),
      envWithHost('env-b', 'grpc://server-b:9000')
    ];

    let collection = makeCollection({ activeEnvUid: 'env-a', envs });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/Only' }], error: null });
    const { result, rerender } = renderHook(({ coll }) => useReflectionManagement(item, coll), {
      initialProps: { coll: collection }
    });
    await act(async () => {
      await result.current.loadMethodsFromReflection('{{host}}');
    });

    collection = makeCollection({ activeEnvUid: 'env-b', envs });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/B/Only' }], error: null });
    rerender({ coll: collection });
    let envBResult;
    await act(async () => {
      envBResult = await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(loadGrpcMethodsFromReflection).toHaveBeenNthCalledWith(1, item, 'coll-1', 'grpc://server-a:9000');
    expect(loadGrpcMethodsFromReflection).toHaveBeenNthCalledWith(2, item, 'coll-1', 'grpc://server-b:9000');
    expect(envBResult.fromCache).toBe(false);
    expect(envBResult.methods).toEqual([{ path: '/B/Only' }]);

    const cache = JSON.parse(localStorage.getItem(CACHE_KEY));
    expect(cache['grpc://server-a:9000']).toEqual([{ path: '/A/Only' }]);
    expect(cache['grpc://server-b:9000']).toEqual([{ path: '/B/Only' }]);
  });

  it('serves the cached result on the second call for the same env (no re-dispatch)', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', 'grpc://server-a:9000')]
    });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/M' }], error: null });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    await act(async () => {
      await result.current.loadMethodsFromReflection('{{host}}');
    });

    let second;
    await act(async () => {
      second = await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(loadGrpcMethodsFromReflection).toHaveBeenCalledTimes(1);
    expect(second.fromCache).toBe(true);
    expect(second.methods).toEqual([{ path: '/A/M' }]);
  });

  it('bypasses the cache when isManualRefresh is true', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', 'grpc://server-a:9000')]
    });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/M' }], error: null });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    await act(async () => {
      await result.current.loadMethodsFromReflection('{{host}}');
    });

    let refreshed;
    await act(async () => {
      refreshed = await result.current.loadMethodsFromReflection('{{host}}', true);
    });

    expect(loadGrpcMethodsFromReflection).toHaveBeenCalledTimes(2);
    expect(loadGrpcMethodsFromReflection).toHaveBeenNthCalledWith(2, item, 'coll-1', 'grpc://server-a:9000');
    expect(refreshed.fromCache).toBe(false);
  });

  it('refuses a non-string url instead of filing its methods under "[object Object]"', async () => {
    const item = makeItem('grpc://server-a:9000');
    const collection = makeCollection({ activeEnvUid: null, envs: [] });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    let outcome;
    await act(async () => {
      outcome = await result.current.loadMethodsFromReflection({ methods: [{ path: '/A/M' }], error: null });
    });

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(outcome.methods).toEqual([]);
    expect(outcome.error).toBeInstanceOf(Error);
    expect(JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')).toEqual({});
  });

  it('reports the url it looked up, whether the lookup succeeded or failed', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', 'grpc://server-a:9000')]
    });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/M' }], error: null });
    let loaded;
    await act(async () => {
      loaded = await result.current.loadMethodsFromReflection('{{host}}');
    });

    mockDispatch.mockResolvedValue({ methods: [], error: new Error('UNAVAILABLE') });
    let failed;
    await act(async () => {
      failed = await result.current.loadMethodsFromReflection('{{host}}', true);
    });

    expect(loaded.resolvedUrl).toBe('grpc://server-a:9000');
    expect(failed.error).toBeInstanceOf(Error);
    expect(failed.resolvedUrl).toBe('grpc://server-a:9000');
  });

  it('reads back no methods for a non-string url', () => {
    const item = makeItem('grpc://server-a:9000');
    const collection = makeCollection({ activeEnvUid: null, envs: [] });
    localStorage.setItem(CACHE_KEY, JSON.stringify({ '[object Object]': [{ path: '/Stale/M' }] }));

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    expect(result.current.hasCachedMethods({})).toBe(false);
    expect(result.current.getCachedMethods({})).toEqual([]);
  });

  it.each([
    ['an empty url', ''],
    ['a whitespace-only url', '   ']
  ])('reflects on nothing and reports no failure for %s', async (_label, url) => {
    const item = makeItem(url);
    const collection = makeCollection({ activeEnvUid: null, envs: [] });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    let outcome;
    await act(async () => {
      outcome = await result.current.loadMethodsFromReflection(url);
    });

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(outcome).toEqual({ methods: [], error: null, resolvedUrl: null, skipped: true });
    expect(result.current.isLoadingMethods).toBe(false);
  });

  it('reflects on nothing when the variable the url is made of resolves to an empty string', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', '')]
    });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    let outcome;
    await act(async () => {
      outcome = await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(outcome.skipped).toBe(true);
    expect(outcome.error).toBeNull();
  });

  it('reflects on nothing when the variable the url is made of resolves to whitespace', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({
      activeEnvUid: 'env-a',
      envs: [envWithHost('env-a', '   ')]
    });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    let outcome;
    await act(async () => {
      outcome = await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(outcome.skipped).toBe(true);
    expect(outcome.error).toBeNull();
  });

  it('drops the queued reflection when the url it was queued for is blanked', () => {
    jest.useFakeTimers();
    const item = makeItem('grpc://server-a:9000');
    const collection = makeCollection({ activeEnvUid: null, envs: [] });
    mockDispatch.mockResolvedValue({ methods: [{ path: '/A/M' }], error: null });

    const { result } = renderHook(() => useReflectionManagement(item, collection));
    const onDone = jest.fn();

    act(() => {
      result.current.scheduleReflection('grpc://server-a:9000', onDone);
      result.current.scheduleReflection('', onDone);
      jest.advanceTimersByTime(10000);
    });

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('keys on the un-interpolated string when a variable is missing from scope', async () => {
    const item = makeItem('{{host}}');
    const collection = makeCollection({ activeEnvUid: null, envs: [] });
    mockDispatch.mockResolvedValue({ methods: [], error: null });

    const { result } = renderHook(() => useReflectionManagement(item, collection));

    await act(async () => {
      await result.current.loadMethodsFromReflection('{{host}}');
    });

    expect(loadGrpcMethodsFromReflection).toHaveBeenCalledWith(item, 'coll-1', '{{host}}');
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    expect(Object.keys(cache)).toEqual(['{{host}}']);
  });
});
