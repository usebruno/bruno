import { useEffect } from 'react';
import { wsResponseReceived, runWsRequestEvent } from 'providers/ReduxStore/slices/collections/index';
import { recordWsNetworkRequest } from 'providers/ReduxStore/slices/logs';
import { useDispatch, useStore } from 'react-redux';
import { isElectron } from 'utils/common/platform';
import { findCollectionByUid, findItemInCollection } from 'utils/collections';
import { updateActiveConnectionsInStore } from 'providers/ReduxStore/slices/collections/actions';

const useWsEventListeners = () => {
  const { ipcRenderer } = window;
  const dispatch = useDispatch();
  const store = useStore();

  useEffect(() => {
    if (!isElectron()) {
      return () => {};
    }

    // Handle WebSocket requestSent event
    const removeWsRequestSentListener = ipcRenderer.on('main:ws:request', (requestId, collectionUid, eventData, networkContext) => {
      dispatch(runWsRequestEvent({
        eventType: 'request',
        itemUid: requestId,
        collectionUid: collectionUid,
        requestUid: requestId,
        eventData
      }));
      dispatch(recordWsNetworkRequest({
        ...networkContext,
        itemUid: requestId,
        collectionUid,
        request: { url: eventData.url, headers: eventData.headers },
        timestamp: eventData.timestamp
      }));
    });

    const removeWsMessageQueuedListener = ipcRenderer.on('main:ws:message-queued', (requestId, collectionUid, { url, timestamp, networkContext }) => {
      const collection = findCollectionByUid(store.getState().collections.collections, collectionUid);
      const item = collection && findItemInCollection(collection, requestId);
      if (!item) return;

      dispatch(recordWsNetworkRequest({
        ...networkContext,
        itemUid: requestId,
        collectionUid,
        request: { url: item.requestSent?.url ?? url },
        timestamp,
        isMessage: true
      }));
    });

    const removeWsUpgradeListener = ipcRenderer.on('main:ws:upgrade', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'upgrade',
        eventData: eventData
      }));
    });

    const removeWsRedirectListener = ipcRenderer.on('main:ws:redirect', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'redirect',
        eventData: eventData
      }));
    });

    // Handle WebSocket message event
    const removeWsMessageListener = ipcRenderer.on('main:ws:message', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'message',
        eventData: eventData
      }));
    });

    // Handle WebSocket open event
    const removeWsOpenListener = ipcRenderer.on('main:ws:open', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'open',
        eventData: eventData
      }));
    });

    // Handle WebSocket close event
    const removeWsCloseListener = ipcRenderer.on('main:ws:close', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'close',
        eventData: eventData
      }));
    });

    // Handle WebSocket error event
    const removeWsErrorListener = ipcRenderer.on('main:ws:error', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'error',
        eventData: eventData
      }));
    });

    // Handle WebSocket connecting event
    const removeWsConnectingListener = ipcRenderer.on('main:ws:connecting', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'connecting',
        eventData: eventData
      }));
    });

    // Handle WebSocket disconnecting event
    const removeWsDisconnectingListener = ipcRenderer.on('main:ws:disconnecting', (requestId, collectionUid, eventData) => {
      dispatch(wsResponseReceived({
        itemUid: requestId,
        collectionUid: collectionUid,
        eventType: 'disconnecting',
        eventData: eventData
      }));
    });

    const removeWsConnectionsChangedListener = ipcRenderer.on('main:ws:connections-changed', (data) => {
      dispatch(updateActiveConnectionsInStore(data));
    });

    return () => {
      removeWsRequestSentListener();
      removeWsMessageQueuedListener();
      removeWsUpgradeListener();
      removeWsRedirectListener();
      removeWsMessageListener();
      removeWsOpenListener();
      removeWsCloseListener();
      removeWsErrorListener();
      removeWsConnectingListener();
      removeWsDisconnectingListener();
      removeWsConnectionsChangedListener();
    };
  }, [dispatch, ipcRenderer, store]);
};

export default useWsEventListeners;
