import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import collections, { clearNetworkHistory, clearRequestTimeline } from 'providers/ReduxStore/slices/collections';
import { sendRequest } from 'providers/ReduxStore/slices/collections/actions';
import { requestAppearsInNetwork } from './request-history';
import useWsEventListeners from './ws-event-listeners';

jest.mock('nanoid', () => ({ customAlphabet: () => () => 'send-id' }));

describe('WebSocket Network history', () => {
  afterEach(() => {
    delete window.ipcRenderer;
    delete window.promptForVariables;
  });

  it('records a post-Clear toolbar send once without reviving the cleared Timeline', async () => {
    const url = 'ws://localhost:9000/echo';
    const item = {
      uid: 'ws-request',
      type: 'ws-request',
      request: { url, body: { mode: 'ws', ws: [{ content: 'hello' }] } }
    };
    const collection = { uid: 'collection', items: [item], environments: [], runtimeVariables: {} };
    const store = configureStore({
      reducer: { collections, globalEnvironments: (state = { globalEnvironments: [] }) => state },
      preloadedState: { collections: { collections: [collection], networkGeneration: 0 } }
    });
    const listeners = new Map();
    const emit = (channel, ...args) => listeners.get(channel)(item.uid, collection.uid, ...args);
    const send = () => store.dispatch(sendRequest(item, collection.uid));
    const timeline = () => store.getState().collections.collections[0].timeline;
    const network = () => timeline().filter((entry) => requestAppearsInNetwork(entry, store.getState().collections.networkGeneration));

    window.promptForVariables = jest.fn();
    window.ipcRenderer = {
      on: (channel, listener) => {
        listeners.set(channel, listener);
        return () => listeners.delete(channel);
      },
      invoke: async (channel, { networkGeneration } = {}) => {
        if (channel === 'renderer:ws:connection-status') return { status: 'connected' };
        if (channel === 'renderer:ws:queue-message') {
          emit('main:ws:message-queued', { url, networkGeneration, timestamp: 10 });
          return { success: true };
        }
        throw new Error(`Unexpected IPC channel: ${channel}`);
      }
    };
    renderHook(useWsEventListeners, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>
    });
    emit('main:ws:request', { url, body: { ws: [{ content: 'pre-clear payload' }] } }, 0);
    emit('main:ws:open', { url });
    store.dispatch(clearRequestTimeline({ itemUid: item.uid, collectionUid: collection.uid }));
    expect(network()).toHaveLength(1);

    const preClearSend = send();
    store.dispatch(clearNetworkHistory());
    await preClearSend;
    emit('main:ws:message', { type: 'outgoing', message: 'late pre-clear payload' });
    expect(network()).toEqual([]);
    expect(timeline()).toEqual([]);

    await send();
    await send();

    expect(network()).toHaveLength(1);
    expect(network()[0]).toMatchObject({
      networkGeneration: 1,
      timelineHidden: true,
      data: { request: { url } }
    });
    expect(network()[0].data.request).toEqual({ url });
    expect(timeline().filter((entry) => !entry.timelineHidden)).toEqual([]);
    expect(store.getState().collections.collections[0].items[0].response).toMatchObject({
      status: 'CONNECTED',
      responses: expect.arrayContaining([{ type: 'outgoing', message: 'late pre-clear payload' }])
    });
  });
});
