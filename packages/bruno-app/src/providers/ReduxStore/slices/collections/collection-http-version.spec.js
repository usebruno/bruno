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
    const state = setVersion(stateWith({}), '2');
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: '2' } });
  });

  it('sets the graphql version separately', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: '2' } } }), '1.1', 'graphql');
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } });
  });

  it('removes only the graphql override when graphql goes back to Inherit', () => {
    const state = setVersion(
      stateWith({ requestSettings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } }),
      'inherit',
      'graphql'
    );
    expect(draftConfig(state).requestSettings).toEqual({ http: { httpVersion: '2' } });
  });

  it('removes only the http override when http goes back to Inherit', () => {
    const state = setVersion(
      stateWith({ requestSettings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } }),
      'inherit'
    );
    expect(draftConfig(state).requestSettings).toEqual({ graphql: { httpVersion: '1.1' } });
  });

  it('drops requestSettings when both go back to Inherit', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: '2' } } }), 'inherit');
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
    let state = setVersion(stateWith({}), '2');
    state = setVersion(state, '1.1', 'graphql');
    expect(exportedSettings(state)).toEqual({ http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } });
  });

  it('writes no settings once both are back to Inherit', () => {
    const state = setVersion(stateWith({ requestSettings: { http: { httpVersion: '2' } } }), 'inherit');
    expect(exportedSettings(state)).toBeUndefined();
  });
});
