import reducer, { setActiveTab, setSelectedRequest, clearSelectedRequest, clearNetworkRequests, recordWsNetworkRequest } from './logs';

const mockRequest = { itemUid: 'item-1', timestamp: 1000, data: {} };

describe('setActiveTab', () => {
  it('preserves selectedRequest when switching away from network tab', () => {
    const stateWithRequest = reducer(undefined, setSelectedRequest(mockRequest));
    expect(stateWithRequest.selectedRequest).toEqual(mockRequest);

    const stateAfterSwitch = reducer(stateWithRequest, setActiveTab('console'));
    expect(stateAfterSwitch.selectedRequest).toEqual(mockRequest);
  });

  it('preserves selectedRequest when switching back to network tab', () => {
    let state = reducer(undefined, setSelectedRequest(mockRequest));
    state = reducer(state, setActiveTab('console'));
    state = reducer(state, setActiveTab('network'));
    expect(state.selectedRequest).toEqual(mockRequest);
  });

  it('clears selectedRequest only when explicitly dispatching clearSelectedRequest', () => {
    let state = reducer(undefined, setSelectedRequest(mockRequest));
    state = reducer(state, clearSelectedRequest());
    expect(state.selectedRequest).toBeNull();
  });
});

describe('clearNetworkRequests', () => {
  it('clears the network requests of one workspace only', () => {
    let state = reducer(undefined, clearNetworkRequests({ workspaceUid: 'ws-a', clearedAt: 1000 }));
    state = reducer(state, clearNetworkRequests({ workspaceUid: 'ws-b', clearedAt: 2000 }));

    expect(state.networkRequestsClearedAt).toEqual({ 'ws-a': 1000, 'ws-b': 2000 });
  });
});

describe('WebSocket Network history', () => {
  const connection = {
    workspaceUid: 'ws-a',
    collectionUid: 'collection',
    itemUid: 'socket',
    clearedAt: 0,
    request: { url: 'ws://localhost/echo' },
    timestamp: 10
  };

  it('ignores late pre-clear activity and records one row for post-clear sends', () => {
    let state = reducer(undefined, recordWsNetworkRequest(connection));
    state = reducer(state, clearNetworkRequests({ workspaceUid: 'ws-a', clearedAt: 20 }));
    state = reducer(state, recordWsNetworkRequest({ ...connection, timestamp: 21, isMessage: true }));
    expect(state.wsNetworkRequests['ws-a']).toBeUndefined();

    const freshSend = { ...connection, clearedAt: 20, timestamp: 22, isMessage: true };
    state = reducer(state, recordWsNetworkRequest(freshSend));
    state = reducer(state, recordWsNetworkRequest({ ...freshSend, timestamp: 23 }));
    expect(state.wsNetworkRequests['ws-a']).toEqual([{
      type: 'request',
      collectionUid: connection.collectionUid,
      itemUid: connection.itemUid,
      timestamp: 22,
      data: { request: connection.request, timestamp: 22 }
    }]);
  });

  it('leaves another workspace’s socket history intact when clearing', () => {
    let state = reducer(undefined, recordWsNetworkRequest(connection));
    state = reducer(state, recordWsNetworkRequest({ ...connection, workspaceUid: 'ws-b' }));
    state = reducer(state, clearNetworkRequests({ workspaceUid: 'ws-a', clearedAt: 20 }));
    expect(state.wsNetworkRequests['ws-a']).toBeUndefined();
    expect(state.wsNetworkRequests['ws-b']).toHaveLength(1);
  });
});
