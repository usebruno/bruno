jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

import jsyaml from 'js-yaml';
import collectionsReducer, { updateCollectionHttpVersion } from 'providers/ReduxStore/slices/collections';
import { exportCollection } from 'utils/exporters/opencollection';

const COLLECTION_UID = 'col-1';
const stateWith = (brunoConfig) => ({
  collections: [{ uid: COLLECTION_UID, root: {}, brunoConfig, items: [] }]
});
const draftConfig = (state) => state.collections[0].draft.brunoConfig;

const setVersion = (state, httpVersion, requestType) =>
  collectionsReducer(state, updateCollectionHttpVersion({ collectionUid: COLLECTION_UID, httpVersion, requestType }));

describe('updateCollectionHttpVersion', () => {
  it('sets the http version by default', () => {
    const state = setVersion(stateWith({}), 'http2');
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: 'http2' } });
  });

  it('sets the graphql version separately', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: 'http2' } } }), 'http1', 'graphql');
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } });
  });

  it('removes only the graphql override when graphql goes back to Inherit', () => {
    const state = setVersion(
      stateWith({ requestSettings: { http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } } }),
      'inherit',
      'graphql'
    );
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: 'http2' } });
  });

  it('removes only the http override when http goes back to Inherit', () => {
    const state = setVersion(
      stateWith({ requestSettings: { http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } } }),
      'inherit'
    );
    expect(draftConfig(state).requestSettings).toEqual({ graphql: { httpVersion: 'http1' } });
  });

  it('drops requestSettings when both go back to Inherit', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: 'http2' } } }), 'inherit');
    expect(draftConfig(state).requestSettings).toBeUndefined();
  });
});

describe('exporting the config the reducer produced', () => {
  const exportedSettings = (state) => {
    const collection = state.collections[0];
    const yaml = exportCollection({ ...collection, brunoConfig: draftConfig(state) });
    return jsyaml.load(yaml).request?.settings;
  };

  it('writes both overrides to request.settings', () => {
    let state = setVersion(stateWith({}), 'http2');
    state = setVersion(state, 'http1', 'graphql');
    expect(exportedSettings(state)).toEqual({ http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } });
  });

  it('writes no settings once both are back to Inherit', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: 'http2' } } }), 'inherit');
    expect(exportedSettings(state)).toBeUndefined();
  });
});
