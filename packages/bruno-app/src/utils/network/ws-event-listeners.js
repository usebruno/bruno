import { useEffect } from 'react';
import { wsResponseReceived, runWsRequestEvent, recordWsNetworkActivity } from 'providers/ReduxStore/slices/collections/index';
import { useDispatch } from 'react-redux';
import { isElectron } from 'utils/common/platform';
import { updateActiveConnectionsInStore } from 'providers/ReduxStore/slices/collections/actions';

const useWsEventListeners = () => {
  const { ipcRenderer } = window;
  const dispatch = useDispatch();

  useEffect(() => {
    if (!isElectron()) {
      return () => {};
    }

    // Handle WebSocket requestSent event
    const removeWsRequestSentListener = ipcRenderer.on('main:ws:request', (requestId, collectionUid, eventData, networkGeneration) => {
      dispatch(runWsRequestEvent({
        eventType: 'request',
        itemUid: requestId,
        collectionUid: collectionUid,
        requestUid: requestId,
        networkGeneration,
        eventData
      }));
    });

    const removeWsMessageQueuedListener = ipcRenderer.on('main:ws:message-queued', (requestId, collectionUid, activity) => {
      dispatch(recordWsNetworkActivity({ ...activity, itemUid: requestId, collectionUid }));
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
  }, [isElectron]);
};

export default useWsEventListeners;
