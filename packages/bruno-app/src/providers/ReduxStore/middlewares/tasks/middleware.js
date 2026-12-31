import get from 'lodash/get';
import each from 'lodash/each';
import filter from 'lodash/filter';
import { createListenerMiddleware } from '@reduxjs/toolkit';
import { removeTaskFromQueue } from 'providers/ReduxStore/slices/app';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { sendRequest } from 'providers/ReduxStore/slices/collections/actions';
import { collectionAddFileEvent, collectionChangeFileEvent, collectionLoadedFromTree } from 'providers/ReduxStore/slices/collections';
import { findCollectionByUid, findItemInCollectionByPathname, getDefaultRequestPaneTab, findItemInCollectionByItemUid } from 'utils/collections/index';
import { normalizePath } from 'utils/common/path';
import { taskTypes } from './utils';

const taskMiddleware = createListenerMiddleware();

const isCollectionInWorkspace = (workspace, collection) => (
  workspace?.scratchCollectionUid === collection.uid
  || (workspace?.collections || []).some((workspaceCollection) => normalizePath(workspaceCollection.path) === normalizePath(collection.pathname))
);

const findWorkspaceUidForCollection = (state, collection) => {
  const { workspaces, activeWorkspaceUid } = state.workspaces;
  if (isCollectionInWorkspace(workspaces.find((workspace) => workspace.uid === activeWorkspaceUid), collection)) {
    return undefined;
  }
  const backgroundWorkspaceUids = Object.keys(state.tabs.tabBarsOfOtherWorkspaces || {});
  return backgroundWorkspaceUids.find((workspaceUid) => (
    isCollectionInWorkspace(workspaces.find((workspace) => workspace.uid === workspaceUid), collection)
  ));
};

/*
 * When a new request is created in the app, a task to open the request is added to the queue.
 * We wait for the File IO to complete, after which the "collectionAddFileEvent" gets dispatched.
 * This middleware listens for the event and checks if there is a task in the queue that matches
 * the collectionUid and itemPathname. If there is a match, we open the request and remove the task
 * from the queue.
 */
taskMiddleware.startListening({
  actionCreator: collectionAddFileEvent,
  effect: (action, listenerApi) => {
    const state = listenerApi.getState();
    const collectionUid = get(action, 'payload.file.meta.collectionUid');

    const openRequestTasks = filter(state.app.taskQueue, { type: taskTypes.OPEN_REQUEST });
    each(openRequestTasks, (task) => {
      if (collectionUid !== task.collectionUid) return;
      const collection = findCollectionByUid(state.collections.collections, collectionUid);
      if (!collection || collection.mountStatus !== 'mounted' || collection.isLoading) return;
      const item = findItemInCollectionByPathname(collection, task.itemPathname);
      if (!item) return;
      listenerApi.dispatch(
        addTab({
          uid: item.uid,
          collectionUid: collection.uid,
          type: item.type,
          pathname: item.pathname,
          requestPaneTab: task?.requestPaneTab || getDefaultRequestPaneTab(item),
          preview: task?.preview ?? true,
          workspaceUid: findWorkspaceUidForCollection(state, collection),
          ...(item.isTransient ? { isTransient: true } : {})
        })
      );
      if (task.autoSend) {
        listenerApi.dispatch(sendRequest(item, collection.uid)).catch(() => {});
      }
      listenerApi.dispatch(removeTaskFromQueue({ taskUid: task.uid }));
    });
  }
});

// v2 tree push also acts as a signal for queued OPEN_REQUEST tasks.
taskMiddleware.startListening({
  actionCreator: collectionLoadedFromTree,
  effect: (action, listenerApi) => {
    const state = listenerApi.getState();
    const collectionUid = get(action, 'payload.collectionUid');

    const openRequestTasks = filter(state.app.taskQueue, { type: taskTypes.OPEN_REQUEST });
    each(openRequestTasks, (task) => {
      if (collectionUid !== task.collectionUid) return;
      const collection = findCollectionByUid(state.collections.collections, collectionUid);
      if (!collection || collection.mountStatus !== 'mounted' || collection.isLoading) return;
      const item = findItemInCollectionByPathname(collection, task.itemPathname);
      if (!item) return;
      listenerApi.dispatch(
        addTab({
          uid: item.uid,
          collectionUid: collection.uid,
          type: item.type,
          pathname: item.pathname,
          requestPaneTab: task?.requestPaneTab || getDefaultRequestPaneTab(item),
          preview: task?.preview ?? true,
          workspaceUid: findWorkspaceUidForCollection(state, collection),
          ...(item.isTransient ? { isTransient: true } : {})
        })
      );
      if (task.autoSend) {
        listenerApi.dispatch(sendRequest(item, collection.uid)).catch(() => {});
      }
      listenerApi.dispatch(removeTaskFromQueue({ taskUid: task.uid }));
    });
  }
});

/*
 * When an example is created or cloned, a task to open the example is added to the queue.
 * We wait for the File IO to complete, after which the "collectionChangeFileEvent" gets dispatched.
 * This middleware listens for the event and checks if there is a task in the queue that matches
 * the collectionUid, itemPathname, and exampleIndex. If there is a match, we open the example
 * tab and remove the task from the queue.
 */
taskMiddleware.startListening({
  actionCreator: collectionChangeFileEvent,
  effect: (action, listenerApi) => {
    const state = listenerApi.getState();
    const collectionUid = get(action, 'payload.file.meta.collectionUid');

    const openExampleTasks = filter(state.app.taskQueue, { type: taskTypes.OPEN_EXAMPLE });
    each(openExampleTasks, (task) => {
      if (collectionUid === task.collectionUid) {
        const collection = findCollectionByUid(state.collections.collections, collectionUid);
        if (collection && collection.mountStatus === 'mounted' && !collection.isLoading) {
          const item = findItemInCollectionByItemUid(collection, task.itemUid);
          if (item && item.examples && item.examples.length > task.exampleIndex) {
            const example = item.examples[task.exampleIndex];
            if (example) {
              listenerApi.dispatch(addTab({
                uid: example.uid,
                collectionUid: collection.uid,
                type: 'response-example',
                itemUid: item.uid,
                pathname: item.pathname,
                exampleName: example.name,
                exampleIndex: task.exampleIndex,
                openInEditMode: !!task.openInEditMode,
                workspaceUid: findWorkspaceUidForCollection(state, collection)
              }));
            }
          }
        }

        listenerApi.dispatch(removeTaskFromQueue({
          taskUid: task.uid
        }));
      }
    });
  }
});

export default taskMiddleware;
