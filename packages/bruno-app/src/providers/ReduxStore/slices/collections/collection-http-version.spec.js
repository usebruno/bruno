jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

import collectionsReducer, { updateCollectionHttpVersion } from 'providers/ReduxStore/slices/collections';

const COLLECTION_UID = 'col-1';
const stateWith = (brunoConfig) => ({
  collections: [{ uid: COLLECTION_UID, root: {}, brunoConfig, items: [] }]
});
const draftConfig = (state) => state.collections[0].draft.brunoConfig;

describe('updateCollectionHttpVersion', () => {
  it('sets the http version by default', () => {
    const state = collectionsReducer(stateWith({}), updateCollectionHttpVersion({ collectionUid: COLLECTION_UID, httpVersion: 'http2' }));
    expect(draftConfig(state).http).toEqual({ version: 'http2' });
    expect(draftConfig(state).graphql).toBeUndefined();
  });

  it('sets the graphql version separately', () => {
    const state = collectionsReducer(
      stateWith({ http: { version: 'http2' } }),
      updateCollectionHttpVersion({ collectionUid: COLLECTION_UID, httpVersion: 'http1', requestType: 'graphql' })
    );
    expect(draftConfig(state).http).toEqual({ version: 'http2' });
    expect(draftConfig(state).graphql).toEqual({ httpVersion: 'http1' });
  });

  it('removes only the graphql override when graphql goes back to Inherit', () => {
    const state = collectionsReducer(
      stateWith({ http: { version: 'http2' }, graphql: { httpVersion: 'http1' } }),
      updateCollectionHttpVersion({ collectionUid: COLLECTION_UID, httpVersion: 'inherit', requestType: 'graphql' })
    );
    expect(draftConfig(state).graphql).toBeUndefined();
    expect(draftConfig(state).http).toEqual({ version: 'http2' });
  });

  it('removes only the http override when http goes back to Inherit', () => {
    const state = collectionsReducer(
      stateWith({ http: { version: 'http2' }, graphql: { httpVersion: 'http1' } }),
      updateCollectionHttpVersion({ collectionUid: COLLECTION_UID, httpVersion: 'inherit' })
    );
    expect(draftConfig(state).http).toBeUndefined();
    expect(draftConfig(state).graphql).toEqual({ httpVersion: 'http1' });
  });
});
