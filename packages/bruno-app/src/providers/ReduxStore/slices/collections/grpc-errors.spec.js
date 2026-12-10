import reducer, { grpcReflectionError, grpcResponseReceived } from 'providers/ReduxStore/slices/collections';

const COLLECTION_UID = 'col-1';
const ITEM_UID = 'grpc-1';

const makeState = (item = {}) => ({
  collections: [
    {
      uid: COLLECTION_UID,
      pathname: '/coll',
      items: [
        {
          uid: ITEM_UID,
          name: 'say_hello',
          type: 'grpc-request',
          draft: null,
          request: { url: 'localhost:50051', methodType: 'unary' },
          ...item
        }
      ]
    }
  ]
});

const itemFrom = (state) => state.collections[0].items[0];

const errorEvent = (error) =>
  grpcResponseReceived({
    itemUid: ITEM_UID,
    collectionUid: COLLECTION_UID,
    eventType: 'error',
    eventData: { error }
  });

describe('gRPC error events', () => {
  it('reports the status and reason the server failed with', () => {
    const state = reducer(
      makeState(),
      errorEvent({ code: 14, details: 'No connection established', message: '14 UNAVAILABLE: No connection established' })
    );

    expect(itemFrom(state).response).toMatchObject({
      isError: true,
      error: 'No connection established',
      statusCode: 14,
      statusText: 'UNAVAILABLE'
    });
  });

  it('falls back to the message when the failure carries no details', () => {
    const state = reducer(makeState(), errorEvent({ code: 2, message: 'Failed to parse message content' }));

    expect(itemFrom(state).response.error).toBe('Failed to parse message content');
  });

  it('reads an error reported as a bare string', () => {
    const state = reducer(makeState(), errorEvent('Failed to start the gRPC request'));

    expect(itemFrom(state).response).toMatchObject({
      isError: true,
      error: 'Failed to start the gRPC request'
    });
  });

  it('only says "Unknown gRPC error" when the failure arrives with nothing to read', () => {
    const state = reducer(makeState(), errorEvent({}));

    expect(itemFrom(state).response.error).toBe('Unknown gRPC error');
  });

  it('keeps a response message out of the generic fallback', () => {
    const state = reducer(
      makeState(),
      grpcResponseReceived({
        itemUid: ITEM_UID,
        collectionUid: COLLECTION_UID,
        eventType: 'response',
        eventData: { error: { code: 12, message: '12 UNIMPLEMENTED: unknown method' } }
      })
    );

    expect(itemFrom(state).response).toMatchObject({
      error: '12 UNIMPLEMENTED: unknown method',
      statusCode: 12,
      statusText: 'UNIMPLEMENTED'
    });
  });
});

describe('gRPC reflection errors', () => {
  it('records the reason reflection failed', () => {
    const state = reducer(
      makeState(),
      grpcReflectionError({ itemUid: ITEM_UID, collectionUid: COLLECTION_UID, error: '14 UNAVAILABLE: no server' })
    );

    expect(itemFrom(state).reflectionError).toBe('14 UNAVAILABLE: no server');
  });

  it('leaves the response of the last call it sent untouched', () => {
    const sent = reducer(
      makeState(),
      grpcResponseReceived({
        itemUid: ITEM_UID,
        collectionUid: COLLECTION_UID,
        eventType: 'response',
        eventData: { error: null, res: { greeting: 'hello' } }
      })
    );

    const state = reducer(
      sent,
      grpcReflectionError({ itemUid: ITEM_UID, collectionUid: COLLECTION_UID, error: '14 UNAVAILABLE: no server' })
    );

    expect(itemFrom(state).response.responses).toStrictEqual([{ greeting: 'hello' }]);
    expect(itemFrom(state).response.isError).toBe(false);
  });

  it('clears once reflection succeeds', () => {
    const failed = reducer(
      makeState(),
      grpcReflectionError({ itemUid: ITEM_UID, collectionUid: COLLECTION_UID, error: '14 UNAVAILABLE: no server' })
    );

    const state = reducer(failed, grpcReflectionError({ itemUid: ITEM_UID, collectionUid: COLLECTION_UID, error: null }));

    expect(itemFrom(state).reflectionError).toBeNull();
  });
});
