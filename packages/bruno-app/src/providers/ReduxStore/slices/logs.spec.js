import reducer, { setActiveTab, setSelectedRequest, clearSelectedRequest, clearNetworkRequests } from './logs';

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
