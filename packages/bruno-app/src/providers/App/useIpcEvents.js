import { useEffect } from 'react';
import {
  updateCookies,
  updatePreferences,
  setGitVersion
} from 'providers/ReduxStore/slices/app';
import {
  updateServerStatus,
  addRequestLogEntries,
  syncRunningMockServers
} from 'providers/ReduxStore/slices/mock-server/index';
import { isMockServerLogListening } from 'utils/mock-server/mock-server-log-subscription';
import { mockServerFileEvent, mockServerFileDeletedEvent } from 'utils/mock-server/mock-server-instances';
import {
  addTab
} from 'providers/ReduxStore/slices/tabs';
import {
  brunoConfigUpdateEvent,
  collectionAddBatchEvent,
  collectionAddDirectoryEvent,
  collectionAddFileEvent,
  collectionChangeFileEvent,
  collectionRenamedEvent,
  collectionUnlinkDirectoryEvent,
  collectionUnlinkEnvFileEvent,
  collectionUnlinkFileEvent,
  processEnvUpdateEvent,
  workspaceEnvUpdateEvent,
  requestCancelled,
  runFolderEvent,
  runRequestEvent,
  scriptEnvironmentUpdateEvent,
  runtimeVariablesUpdateEvent,
  streamDataReceived,
  setDotEnvVariables
} from 'providers/ReduxStore/slices/collections';
import { collectionAddEnvFileEvent, openCollectionEvent, hydrateCollectionWithUiStateSnapshot, persistActiveEnvironment, collectionVariablesUpdateEvent } from 'providers/ReduxStore/slices/collections/actions';
import {
  workspaceOpenedEvent,
  workspaceConfigUpdatedEvent,
  hydrateSnapshotForOpenedCollection,
  restoreActiveWorkspaceFromSnapshot
} from 'providers/ReduxStore/slices/workspaces/actions';
import { openCollectionModal, recentCollectionsChangedEvent } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { myComputerCollectionsFound, myComputerScanFinished } from 'providers/ReduxStore/slices/open-collection-modal';
import { workspaceDotEnvUpdateEvent, setWorkspaceDotEnvVariables } from 'providers/ReduxStore/slices/workspaces';
import toast from 'react-hot-toast';
import { useDispatch, useStore } from 'react-redux';
import { isElectron } from 'utils/common/platform';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import { globalEnvironmentsUpdateEvent, updateGlobalEnvironments, _clearScriptGlobalEnvBaseline } from 'providers/ReduxStore/slices/global-environments';
import { collectionAddOauth2CredentialsByUrl, collectionAddOauth2TimelineEntry, collectionClearOauth2CredentialsByCredentialsId, updateCollectionLoadingState, collectionLoadedFromTree } from 'providers/ReduxStore/slices/collections/index';
import { migrationProgressEvent } from 'providers/ReduxStore/slices/collection-migration';
import { addLog } from 'providers/ReduxStore/slices/logs';
import { loadNotifications } from 'providers/ReduxStore/slices/notifications';
import { updateSystemResources } from 'providers/ReduxStore/slices/performance';
import { apiSpecAddFileEvent, apiSpecChangeFileEvent } from 'providers/ReduxStore/slices/apiSpec';
import { findCollectionByUid, findItemInCollectionByPathname } from 'utils/collections/index';

// Debug only: enable in DevTools with localStorage.setItem('BRUNO_DEBUG_WATCHER', '1') and reload.
// Logs every collection tree update from the watcher and whether it ended up in the sidebar.
const isWatcherDebugEnabled = () => {
  try {
    return window.localStorage.getItem('BRUNO_DEBUG_WATCHER') === '1';
  } catch (err) {
    return false;
  }
};

const TREE_ITEM_TYPES = ['addFile', 'addDir', 'change', 'unlink', 'unlinkDir'];

const logTreeUpdateOutcome = (store, type, val) => {
  const entries = type === 'addBatch' ? (val || []) : [{ type, payload: val }];
  const receivedAt = new Date().toISOString();
  console.log(`[watcher-ui ${receivedAt}] received`, type, type === 'addBatch' ? `${entries.length} events` : val?.meta?.pathname);

  // unlink is dispatched after 100ms, so check a bit later than that
  setTimeout(() => {
    const collections = store.getState().collections.collections;
    let missed = 0;
    entries.forEach(({ type: entryType, payload }) => {
      if (!TREE_ITEM_TYPES.includes(entryType)) return;
      const meta = payload?.meta || {};
      const collection = findCollectionByUid(collections, meta.collectionUid);
      const item = collection ? findItemInCollectionByPathname(collection, meta.pathname) : null;
      const shouldBePresent = entryType !== 'unlink' && entryType !== 'unlinkDir';
      const applied = shouldBePresent ? Boolean(item) : !item;
      if (!applied) missed += 1;
      if (!applied || type !== 'addBatch') {
        console.log(`[watcher-ui ${new Date().toISOString()}] ${applied ? 'applied' : 'NOT APPLIED'}`, entryType, meta.pathname, {
          collectionFound: Boolean(collection),
          collectionPath: collection?.pathname,
          inSidebar: Boolean(item)
        });
      }
    });
    if (type === 'addBatch') {
      console.log(`[watcher-ui ${new Date().toISOString()}] batch applied`, { events: entries.length, notApplied: missed });
    }
  }, 300);
};

const useIpcEvents = () => {
  const dispatch = useDispatch();
  const store = useStore();

  useEffect(() => {
    if (!isElectron()) {
      return () => {};
    }

    const { ipcRenderer } = window;

    const _collectionTreeUpdated = (type, val) => {
      if (isWatcherDebugEnabled()) {
        logTreeUpdateOutcome(store, type, val);
      }
      if (window.__IS_DEV__) {
        console.log(type);
        console.log(val);
      }
      if (type === 'addBatch') {
        dispatch(collectionAddBatchEvent({ events: val }));
      }
      if (type === 'addDir') {
        dispatch(
          collectionAddDirectoryEvent({
            dir: val
          })
        );
      }
      if (type === 'addFile') {
        dispatch(
          collectionAddFileEvent({
            file: val
          })
        );
      }
      if (type === 'change') {
        dispatch(
          collectionChangeFileEvent({
            file: val
          })
        );
      }
      if (type === 'unlink') {
        setTimeout(() => {
          dispatch(
            collectionUnlinkFileEvent({
              file: val
            })
          );
        }, 100);
      }
      if (type === 'unlinkDir') {
        dispatch(
          collectionUnlinkDirectoryEvent({
            directory: val
          })
        );
      }
      if (type === 'addEnvironmentFile') {
        dispatch(collectionAddEnvFileEvent(val));
      }
      if (type === 'unlinkEnvironmentFile') {
        dispatch(collectionUnlinkEnvFileEvent(val));
      }
    };

    const _apiSpecTreeUpdated = (type, val) => {
      if (window.__IS_DEV__) {
        console.log('API Spec update:', type);
        console.log(val);
      }
      if (type === 'addFile') {
        dispatch(apiSpecAddFileEvent({ data: val }));
      }
      if (type === 'changeFile') {
        dispatch(apiSpecChangeFileEvent({ data: val }));
      }
    };
    ipcRenderer.invoke('renderer:ready');

    const removeCollectionTreeUpdateListener = ipcRenderer.on('main:collection-tree-updated', _collectionTreeUpdated);

    const removeApiSpecTreeUpdateListener = ipcRenderer.on('main:apispec-tree-updated', _apiSpecTreeUpdated);

    const removeCollectionMigrationProgressListener = ipcRenderer.on(
      'main:collection-migration-progress',
      (progress) => {
        dispatch(migrationProgressEvent(progress));
      }
    );

    const removeOpenCollectionListener = ipcRenderer.on('main:collection-opened', async (pathname, uid, brunoConfig, options) => {
      try {
        await dispatch(openCollectionEvent(uid, pathname, brunoConfig, options));
      } finally {
        dispatch(hydrateSnapshotForOpenedCollection(pathname));
      }
    });

    const removeOpenWorkspaceListener = ipcRenderer.on('main:workspace-opened', (workspacePath, workspaceUid, workspaceConfig) => {
      dispatch(workspaceOpenedEvent(workspacePath, workspaceUid, workspaceConfig));
    });

    const removeOpenCollectionModalListener = ipcRenderer.on('main:open-collection', () => {
      dispatch(openCollectionModal(OPEN_COLLECTION_PAGE.MY_COMPUTER));
    });

    const removeRecentCollectionsChangedListener = ipcRenderer.on('main:recent-collections-changed', () => {
      dispatch(recentCollectionsChangedEvent());
    });

    const removeCollectionScanBatchListener = ipcRenderer.on('main:collection-scan:batch', (batch) => {
      dispatch(myComputerCollectionsFound(batch));
    });

    const removeCollectionScanDoneListener = ipcRenderer.on('main:collection-scan:done', (result) => {
      dispatch(myComputerScanFinished(result));
    });

    const removeWorkspacesReadyListener = ipcRenderer.on('main:workspaces-ready', () => {
      dispatch(restoreActiveWorkspaceFromSnapshot());
    });

    const removeWorkspaceConfigUpdatedListener = ipcRenderer.on('main:workspace-config-updated', (workspacePath, workspaceUid, workspaceConfig) => {
      dispatch(workspaceConfigUpdatedEvent(workspacePath, workspaceUid, workspaceConfig));
    });

    const removeWorkspaceEnvironmentAddedListener = ipcRenderer.on('main:workspace-environment-added', (workspaceUid, file) => {
      const state = store.getState();
      const activeWorkspaceUid = state.workspaces?.activeWorkspaceUid;
      if (activeWorkspaceUid === workspaceUid) {
        const workspace = state.workspaces?.workspaces?.find((w) => w.uid === workspaceUid);
        if (workspace) {
          ipcRenderer.invoke('renderer:get-global-environments', {
            workspaceUid,
            workspacePath: workspace.pathname
          }).then((result) => {
            dispatch(updateGlobalEnvironments(result));
          }).catch((error) => {
            console.error('Error refreshing global environments:', error);
          });
        }
      }
    });

    const removeWorkspaceEnvironmentChangedListener = ipcRenderer.on('main:workspace-environment-changed', (workspaceUid, file) => {
      const state = store.getState();
      const activeWorkspaceUid = state.workspaces?.activeWorkspaceUid;
      if (activeWorkspaceUid === workspaceUid) {
        const workspace = state.workspaces?.workspaces?.find((w) => w.uid === workspaceUid);
        if (workspace) {
          ipcRenderer.invoke('renderer:get-global-environments', {
            workspaceUid,
            workspacePath: workspace.pathname
          }).then((result) => {
            dispatch(updateGlobalEnvironments(result));
          }).catch((error) => {
            console.error('Error refreshing global environments:', error);
          });
        }
      }
    });

    const removeWorkspaceEnvironmentDeletedListener = ipcRenderer.on('main:workspace-environment-deleted', (workspaceUid, environmentUid) => {
      const state = store.getState();
      const activeWorkspaceUid = state.workspaces?.activeWorkspaceUid;
      if (activeWorkspaceUid === workspaceUid) {
        const workspace = state.workspaces?.workspaces?.find((w) => w.uid === workspaceUid);
        if (workspace) {
          ipcRenderer.invoke('renderer:get-global-environments', {
            workspaceUid,
            workspacePath: workspace.pathname
          }).then((result) => {
            dispatch(updateGlobalEnvironments(result));
          }).catch((error) => {
            console.error('Error refreshing global environments:', error);
          });
        }
      }
    });

    const removeDisplayErrorListener = ipcRenderer.on('main:display-error', (error) => {
      if (typeof error === 'string') {
        return toast.error(error || 'Something went wrong!');
      }
      if (typeof error === 'object') {
        return toast.error(error.message || 'Something went wrong!');
      }
    });

    const removeRuntimeVariablesUpdateListener = ipcRenderer.on('main:runtime-variables-update', (val) => {
      dispatch(runtimeVariablesUpdateEvent(val));
    });

    const removeScriptEnvUpdateListener = ipcRenderer.on('main:script-environment-update', (val) => {
      dispatch(scriptEnvironmentUpdateEvent(val));
      if (val.collectionUid) {
        dispatch(persistActiveEnvironment(val.collectionUid));
      }
    });

    const removeGlobalEnvironmentVariablesUpdateListener = ipcRenderer.on('main:global-environment-variables-update', (val) => {
      dispatch(globalEnvironmentsUpdateEvent(val));
    });

    const removeCollectionVariablesUpdateListener = ipcRenderer.on('main:collection-variables-update', (val) => {
      dispatch(collectionVariablesUpdateEvent(val));
    });

    const removeCollectionRenamedListener = ipcRenderer.on('main:collection-renamed', (val) => {
      dispatch(collectionRenamedEvent(val));
    });

    const removeRunFolderEventListener = ipcRenderer.on('main:run-folder-event', (val) => {
      // Folder runs reuse the workspace baseline across N requests; clear it
      // per request so request N's global-env update doesn't diff against
      // request N-1's pre-flush snapshot.
      if (val.type === 'testrun-started' || val.type === 'request-queued') {
        dispatch(_clearScriptGlobalEnvBaseline());
      }
      dispatch(runFolderEvent(val));
    });

    const removeRunRequestEventListener = ipcRenderer.on('main:run-request-event', (val) => {
      dispatch(runRequestEvent(val));
    });

    const removeProcessEnvUpdatesListener = ipcRenderer.on('main:process-env-update', (val) => {
      dispatch(processEnvUpdateEvent(val));
    });

    const removeWorkspaceDotEnvUpdatesListener = ipcRenderer.on('main:workspace-dotenv-update', (val) => {
      dispatch(workspaceDotEnvUpdateEvent(val));
      dispatch(workspaceEnvUpdateEvent({ processEnvVariables: val.processEnvVariables }));
    });

    const removeDotEnvFileUpdateListener = ipcRenderer.on('main:dotenv-file-update', (val) => {
      const { type, collectionUid, workspaceUid, filename, variables, exists, processEnvVariables } = val;

      if (type === 'collection' && collectionUid) {
        dispatch(setDotEnvVariables({
          collectionUid,
          variables,
          exists,
          filename
        }));
        if (filename === '.env') {
          dispatch(processEnvUpdateEvent({ collectionUid, processEnvVariables }));
        }
      } else if (type === 'workspace' && workspaceUid) {
        dispatch(setWorkspaceDotEnvVariables({
          workspaceUid,
          variables,
          exists,
          filename
        }));
        if (filename === '.env') {
          dispatch(workspaceDotEnvUpdateEvent(val));
          dispatch(workspaceEnvUpdateEvent({ processEnvVariables }));
        }
      }
    });

    const removeConsoleLogListener = ipcRenderer.on('main:console-log', (val) => {
      console[val.type](...val.args);
      dispatch(addLog({
        type: val.type,
        args: val.args,
        timestamp: new Date().toISOString()
      }));
    });

    const removeSystemResourcesListener = ipcRenderer.on('main:filesync-system-resources', (resourceData) => {
      dispatch(updateSystemResources(resourceData));
    });

    const removeConfigUpdatesListener = ipcRenderer.on('main:bruno-config-update', (val) =>
      dispatch(brunoConfigUpdateEvent(val))
    );

    const removeShowPreferencesListener = ipcRenderer.on('main:open-preferences', () => {
      const state = store.getState();
      const activeWorkspaceUid = state.workspaces?.activeWorkspaceUid;
      const workspaces = state.workspaces?.workspaces;
      const tabs = state.tabs?.tabs;
      const activeTabUid = state.tabs?.activeTabUid;
      const activeTab = tabs?.find((t) => t.uid === activeTabUid);

      const activeWorkspace = workspaces?.find((w) => w.uid === activeWorkspaceUid);
      const collectionUid = activeTab?.collectionUid || activeWorkspace?.scratchCollectionUid;

      dispatch(
        addTab({
          type: 'preferences',
          uid: collectionUid ? `${collectionUid}-preferences` : 'preferences',
          collectionUid
        })
      );
    });

    const removePreferencesUpdatesListener = ipcRenderer.on('main:load-preferences', (val) => {
      dispatch(updatePreferences(val));
    });

    const removeCookieUpdateListener = ipcRenderer.on('main:cookies-update', (val) => {
      dispatch(updateCookies(val));
    });

    const removeGlobalEnvironmentsUpdatesListener = ipcRenderer.on('main:load-global-environments', (val) => {
      dispatch(updateGlobalEnvironments(val));
    });

    const removeSnapshotHydrationListener = ipcRenderer.on('main:hydrate-app-with-ui-state-snapshot', (val) => {
      dispatch(hydrateCollectionWithUiStateSnapshot(val));
    });

    const removeCollectionOauth2CredentialsUpdatesListener = ipcRenderer.on('main:credentials-update', (val) => {
      const payload = {
        ...val,
        itemUid: val.itemUid || null,
        folderUid: val.folderUid || null,
        credentialsId: val.credentialsId || 'credentials'
      };
      dispatch(collectionAddOauth2CredentialsByUrl(payload));
    });

    const removeCollectionOauth2CredentialsClearListener = ipcRenderer.on('main:credentials-clear', (val) => {
      dispatch(collectionClearOauth2CredentialsByCredentialsId(val));
    });

    const removeOauth2AuthorizationFailedListener = ipcRenderer.on('main:oauth2-authorization-failed', (val) => {
      dispatch(collectionAddOauth2TimelineEntry(val));
    });

    const removeHttpStreamNewDataListener = ipcRenderer.on('main:http-stream-new-data', (val) => {
      dispatch(streamDataReceived(val));
    });

    const removeHttpStreamEndListener = ipcRenderer.on('main:http-stream-end', (val) => {
      dispatch(requestCancelled(val));
    });

    const removeCollectionLoadingStateListener = ipcRenderer.on('main:collection-loading-state-updated', (val) => {
      dispatch(updateCollectionLoadingState(val));
    });

    const gitVersionListener = ipcRenderer.on('main:git-version', (val) => {
      dispatch(setGitVersion(val));
    });

    // Mock server events
    const removeMockServerStatusListener = ipcRenderer.on('main:mock-server-status-changed', (val) => {
      dispatch(updateServerStatus(val));
    });

    const removeMockServerRequestLogListener = ipcRenderer.on('main:mock-server-request-log-batch', (val) => {
      if (!isMockServerLogListening(val?.mockServerUid)) {
        return;
      }

      dispatch(addRequestLogEntries(val));
    });

    const removeMockServerAddedListener = ipcRenderer.on('main:workspace-mock-server-added', (workspaceUid, mockServerFile) => {
      dispatch(mockServerFileEvent(workspaceUid, mockServerFile));
    });

    const removeMockServerChangedListener = ipcRenderer.on('main:workspace-mock-server-changed', (workspaceUid, mockServerFile) => {
      dispatch(mockServerFileEvent(workspaceUid, mockServerFile));
    });

    const removeMockServerDeletedListener = ipcRenderer.on('main:workspace-mock-server-deleted', (workspaceUid, mockServerUid) => {
      dispatch(mockServerFileDeletedEvent(workspaceUid, mockServerUid));
    });

    const removeLoadNotificationsListener = ipcRenderer.on('main:load-notifications', (notifications) => {
      dispatch(loadNotifications(notifications));
    });
    dispatch(syncRunningMockServers());

    const removeCollectionTreeLoadedListener = ipcRenderer.on('main:collection-tree-loaded', ({ collectionUid, tree }) => {
      dispatch(collectionLoadedFromTree({ collectionUid, tree }));
    });

    const removeCollectionLoadingStateV2Listener = ipcRenderer.on('main:collection-loading-state-updated-v2', (val) => {
      dispatch(updateCollectionLoadingState(val));
    });

    const removeBrunoConfigUpdateV2Listener = ipcRenderer.on('main:bruno-config-update-v2', (val) => {
      dispatch(brunoConfigUpdateEvent(val));
    });

    return () => {
      removeCollectionTreeLoadedListener();
      removeCollectionLoadingStateV2Listener();
      removeBrunoConfigUpdateV2Listener();
      removeCollectionTreeUpdateListener();
      removeApiSpecTreeUpdateListener();
      removeOpenCollectionListener();
      removeCollectionMigrationProgressListener();
      removeOpenWorkspaceListener();
      removeOpenCollectionModalListener();
      removeRecentCollectionsChangedListener();
      removeCollectionScanBatchListener();
      removeCollectionScanDoneListener();
      removeWorkspacesReadyListener();
      removeWorkspaceConfigUpdatedListener();
      removeWorkspaceEnvironmentAddedListener();
      removeWorkspaceEnvironmentChangedListener();
      removeWorkspaceEnvironmentDeletedListener();
      removeDisplayErrorListener();
      removeScriptEnvUpdateListener();
      removeGlobalEnvironmentVariablesUpdateListener();
      removeCollectionRenamedListener();
      removeRunFolderEventListener();
      removeRunRequestEventListener();
      removeProcessEnvUpdatesListener();
      removeWorkspaceDotEnvUpdatesListener();
      removeDotEnvFileUpdateListener();
      removeConsoleLogListener();
      removeConfigUpdatesListener();
      removeShowPreferencesListener();
      removePreferencesUpdatesListener();
      removeCookieUpdateListener();
      removeGlobalEnvironmentsUpdatesListener();
      removeSnapshotHydrationListener();
      removeCollectionOauth2CredentialsUpdatesListener();
      removeCollectionOauth2CredentialsClearListener();
      removeOauth2AuthorizationFailedListener();
      removeHttpStreamNewDataListener();
      removeHttpStreamEndListener();
      removeCollectionLoadingStateListener();
      removeCollectionVariablesUpdateListener();
      removeRuntimeVariablesUpdateListener();
      removeSystemResourcesListener();
      gitVersionListener();
      removeMockServerStatusListener();
      removeMockServerRequestLogListener();
      removeMockServerAddedListener();
      removeMockServerChangedListener();
      removeMockServerDeletedListener();
      removeLoadNotificationsListener();
    };
  }, [isElectron]);
};

export default useIpcEvents;
