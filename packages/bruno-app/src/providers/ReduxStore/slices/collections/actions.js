import { collectionSchema, environmentSchema, itemSchema } from '@usebruno/schema';
import { parseQueryParams, extractPromptVariables, getDataTypeFromValue, nextCopyName, resolveEnvironmentInheritance } from '@usebruno/common/utils';
import { DEFAULT_HTTP_ITEM_SETTINGS } from '@usebruno/common';
import { REQUEST_TYPES, DEFAULT_COLLECTION_FORMAT, VARIABLE_ADD_SCOPES } from 'utils/common/constants';
import cloneDeep from 'lodash/cloneDeep';
import filter from 'lodash/filter';
import find from 'lodash/find';
import last from 'lodash/last';
import get from 'lodash/get';
import isEqual from 'lodash/isEqual';
import set from 'lodash/set';
import trim from 'lodash/trim';
import path, { normalizePath, isPathExternalToBasePath } from 'utils/common/path';
import { insertTaskIntoQueue } from 'providers/ReduxStore/slices/app';
import toast from 'react-hot-toast';
import SaveFileErrorModal from 'components/Errors/SaveFileErrorModal/index';
import {
  findCollectionByUid,
  findEnvironmentInCollection,
  findItemInCollection,
  findItemInCollectionByPathname,
  findParentItemInCollection,
  isItemAFolder,
  refreshUidsInItem,
  isItemARequest,
  getAllVariables,
  transformRequestToSaveToFilesystem,
  transformCollectionRootToSave,
  resolveEnabledVariable,
  buildSidebarEntries,
  getCollectionPathKey,
  getVisibleSidebarUidsInOrder,
  generateTransientRequestName,
  isPutObjectPresignedUrl
} from 'utils/collections';
import { uuid, waitForNextTick, pluralizeWord } from 'utils/common';
import { formatIpcError } from 'utils/common/error';
import { cancelNetworkRequest, connectWS, sendGrpcRequest, sendNetworkRequest, sendWsRequest } from 'utils/network/index';
import { callIpc } from 'utils/common/ipc';
import brunoClipboard from 'utils/bruno-clipboard';

import {
  collectionAddEnvFileEvent as _collectionAddEnvFileEvent,
  createCollection as _createCollection,
  removeCollection as _removeCollection,
  selectEnvironment as _selectEnvironment,
  applyDefaultEnvironment as _applyDefaultEnvironment,
  sortCollections as _sortCollections,
  updateCollectionMountStatus,
  moveCollection,
  deleteItem as _deleteItemFromState,
  brunoConfigUpdateEvent as _brunoConfigUpdateEvent,
  workspaceEnvUpdateEvent,
  requestCancelled,
  resetRunResults,
  responseReceived,
  updateLastAction,
  setCollectionSecurityConfig,
  updateCollectionVersion as _updateCollectionVersion,
  collectionAddOauth2CredentialsByUrl,
  collectionAddOauth2TimelineEntry,
  collectionClearOauth2CredentialsByUrlAndCredentialsId,
  initRunRequestEvent,
  updateRunnerConfiguration as _updateRunnerConfiguration,
  updateActiveConnections,
  saveRequest as _saveRequest,
  saveRequests as _saveRequests,
  saveEnvironment as _saveEnvironment,
  saveEnvironmentExtends as _saveEnvironmentExtends,
  updateEnvironmentColor as _updateEnvironmentColor,
  saveCollectionDraft,
  saveFolderDraft,
  addVar,
  updateVar,
  deleteVar,
  addFolderVar,
  updateFolderVar,
  deleteFolderVar,
  addCollectionVar,
  updateCollectionVar,
  deleteCollectionVar,
  clearEnvironmentsDraft,
  scriptUpdateCollectionVars,
  setScriptCollVarBaseline,
  _clearScriptCollectionBaselines,
  addTransientDirectory,
  addSaveTransientRequestModal,
  updatePathParam,
  toggleCollection,
  expandCollection,
  expandItem,
  setSidebarSelection,
  addCopyNameReservation,
  settleCopyNameReservation,
  removeCopyNameReservation
} from './index';

import { each } from 'lodash';
import { closeAllCollectionTabs, closeTabs as _closeTabs, clearActiveTab, clearExampleEditModesForItems, focusTab, reopenLastClosedTab, setSidebarRevealRequest } from 'providers/ReduxStore/slices/tabs';
import { restoreCollectionTabs } from 'providers/ReduxStore/slices/mock-server/actions';
import { clearOpenApiSyncTabState } from 'providers/ReduxStore/slices/openapi-sync';
import { removeCollectionFromWorkspace, updateWorkspace } from 'providers/ReduxStore/slices/workspaces';
import { resolveRequestFilename } from 'utils/common/platform';
import { interpolateUrl, parsePathParams, splitOnFirst } from 'utils/url/index';
import { sendCollectionOauth2Request as _sendCollectionOauth2Request } from 'utils/network/index';
import {
  getGlobalEnvironmentVariables,
  getGlobalEnvironmentName,
  getGlobalEnvironmentIdentity,
  findCollectionByPathname,
  getReorderedItemsInTargetDirectory,
  resetSequencesInFolder,
  getReorderedItemsInSourceDirectory,
  calculateDraggedItemNewPathname,
  transformFolderRootToSave,
  getTreePathFromCollectionToItem,
  mergeHeaders,
  isPathOrDescendant,
  isCollectionItemCollapsed,
  getWorkspaceDrafts,
  flattenItems
} from 'utils/collections/index';
import { sanitizeName } from 'utils/common/regex';
import { applyScriptEnvVars, getScriptModifiedKeys, writesCollidingSecrets, DUPLICATE_SECRET_NAMES_ERROR, isEnvironmentValidationError } from 'utils/environments';
import { getInvalidVariableNames, invalidVariableNamesError } from 'utils/common/variables';
import { safeParseJSON, safeStringifyJSON } from 'utils/common/index';
import { resolveInheritedAuth } from 'utils/auth';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { selectActiveWorkspace, selectCollectionsWithOpenTabs } from 'src/selectors/collections';
import { getNeighbourCollectionUid, getWorkspaceTab } from 'utils/tabs';
import { updateSettingsSelectedTab, updateSettingsSection } from './index';
import { migrationStarted, migrationCancelRequested, migrationEnded } from 'providers/ReduxStore/slices/collection-migration';
import {
  bulkMigrationStarted,
  bulkMigrationRetryStarted,
  bulkMigrationItemStarted,
  bulkMigrationItemEnded,
  bulkMigrationCancelRequested,
  bulkMigrationEnded
} from 'providers/ReduxStore/slices/bulk-collection-migration';
import { flushSnapshotNow } from 'providers/ReduxStore/middlewares/snapshot/middleware';
import { saveGlobalEnvironment, clearGlobalEnvironmentDraft, _clearScriptGlobalEnvBaseline } from 'providers/ReduxStore/slices/global-environments';
import { getTabToFocusForCurrentWorkspace } from 'providers/ReduxStore/slices/workspaces/getTabToFocusForCurrentWorkspace';
import { clearPersistedScope } from 'hooks/usePersistedState/PersistedScopeProvider';
import {
  getCollectionEnvironmentPath,
  findCollectionEnvironmentFromSnapshot,
  hydrateCollectionTabs,
  hydrateSnapshotLookups
} from 'utils/snapshot';

export const renameCollection = (newName, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }
    const { ipcRenderer } = window;
    ipcRenderer.invoke('renderer:rename-collection', newName, collection.pathname).then(resolve).catch(reject);
  });
};

export const saveRequest = (itemUid, collectionUid, silent = false) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const tempDirectory = state.collections.tempDirectories?.[collectionUid];
  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);
    const item = findItemInCollection(collectionCopy, itemUid);
    if (!item) {
      return reject(new Error('Not able to locate item'));
    }

    const isTransient = tempDirectory && item.pathname.startsWith(tempDirectory);
    if (isTransient) {
      dispatch(addSaveTransientRequestModal({ item, collection }));
      return reject();
    }

    const savedDraft = findItemInCollection(collection, itemUid).draft;
    const itemToSave = transformRequestToSaveToFilesystem(item);
    const { ipcRenderer } = window;

    itemSchema
      .validate(itemToSave)
      .then((validatedItem) => ipcRenderer.invoke('renderer:save-request', item.pathname, validatedItem, collection.format))
      .then(() => {
        if (!silent) {
          toast.success('Request saved successfully');
        }
        dispatch(
          _saveRequest({
            itemUid,
            collectionUid,
            savedDraft
          })
        );
      })
      .then(resolve)
      .catch((err) => {
        toast.error(err.message || 'Failed to save request!');
        reject(err);
      });
  });
};

export const saveFile = (content, itemUid, collectionUid, silent = false) => async (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const tempDirectory = state.collections.tempDirectories?.[collectionUid];

  if (!collection) {
    throw new Error('Collection not found');
  }

  const collectionCopy = cloneDeep(collection);
  const item = findItemInCollection(collectionCopy, itemUid);

  // Item is not used to save the bru file
  // This is to validate if the bru content is associated with a valid item
  if (!item) {
    throw new Error('Not able to locate item');
  }

  const isTransient = tempDirectory && item.pathname.startsWith(tempDirectory);
  if (isTransient) {
    if (!silent) {
      dispatch(addSaveTransientRequestModal({ item, collection }));
    }
    throw new Error('Cannot save transient request');
  }

  const { ipcRenderer } = window;
  try {
    if (['http-request', 'graphql-request'].includes(item?.type)) {
      const json = await ipcRenderer.invoke('renderer:convert-to-json', item, content, collection.format);
      delete json.isTransient;
      await itemSchema.validate(json);
    }
  } catch (err) {
    if (!silent) {
      toast.custom(<SaveFileErrorModal error={err.message} />);
    }
    throw err;
  }

  try {
    await ipcRenderer.invoke('renderer:save-file', item.pathname, content);
    if (!silent) {
      toast.success('File saved successfully!');
    }
  } catch (err) {
    if (!silent) {
      toast.error('Failed to save file!');
    }
    throw err;
  }
};

export const saveMultipleRequests = (items) => (dispatch, getState) => {
  const state = getState();
  const { collections } = state.collections;

  return new Promise((resolve, reject) => {
    const itemsToSave = [];
    each(items, (item) => {
      const collection = findCollectionByUid(collections, item.collectionUid);
      if (collection) {
        const itemToSave = transformRequestToSaveToFilesystem(item);
        const validatedItem = itemSchema.validateSync(itemToSave);
        if (validatedItem) {
          itemsToSave.push({
            item: validatedItem,
            pathname: item.pathname,
            format: collection.format
          });
        }
      }
    });

    const { ipcRenderer } = window;

    ipcRenderer
      .invoke('renderer:save-multiple-requests', itemsToSave)
      .then(() => {
        const savedDraftsByCollection = new Map();
        each(items, (item) => {
          if (!savedDraftsByCollection.has(item.collectionUid)) {
            savedDraftsByCollection.set(item.collectionUid, []);
          }
          savedDraftsByCollection.get(item.collectionUid).push({ itemUid: item.uid, savedDraft: item.draft });
        });
        savedDraftsByCollection.forEach((savedDrafts, collectionUid) => {
          dispatch(_saveRequests({ collectionUid, savedDrafts }));
        });
      })
      .then(resolve)
      .catch(reject);
  }).catch((err) => {
    toast.error(err?.name === 'ValidationError' ? err.message : 'Failed to save requests!');
    throw err;
  });
};

export const saveCollectionVersion = (collectionUid, version) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const updatedVersion = typeof version === 'string' ? version.trim() : '';

    const brunoConfigToSave = { ...(collection.brunoConfig || {}) };
    if (updatedVersion) {
      brunoConfigToSave.version = updatedVersion;
    } else {
      delete brunoConfigToSave.version;
    }

    const { ipcRenderer } = window;

    ipcRenderer
      .invoke('renderer:update-bruno-config', brunoConfigToSave, collection.pathname, collection.root)
      .then(() => {
        dispatch(_updateCollectionVersion({ collectionUid, version: updatedVersion }));
        toast.success('Collection version updated');
      })
      .then(resolve)
      .catch((err) => {
        toast.error('Failed to update collection version');
        reject(err);
      });
  });
};

export const saveFolderRoot = (collectionUid, folderUid, silent = false) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const folder = findItemInCollection(collection, folderUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    if (!folder) {
      return reject(new Error('Folder not found'));
    }

    const { ipcRenderer } = window;

    // Use draft if it exists, otherwise use root
    const folderRootToSave = transformFolderRootToSave(folder);

    const folderData = {
      name: folder.name,
      folderPathname: folder.pathname,
      collectionPathname: collection.pathname,
      root: folderRootToSave
    };

    ipcRenderer
      .invoke('renderer:save-folder-root', folderData)
      .then(() => {
        if (!silent) {
          toast.success('Folder Settings saved successfully');
        }
        // If there was a draft, save it to root and clear the draft
        if (folder.draft) {
          dispatch(saveFolderDraft({ collectionUid, folderUid }));
        }
      })
      .then(resolve)
      .catch((err) => {
        toast.error('Failed to save folder settings!');
        reject(err);
      });
  });
};

export const saveMultipleCollections = (collectionDrafts) => async (dispatch, getState) => {
  const { collections } = getState().collections;
  const { ipcRenderer } = window;

  try {
    await Promise.all(
      collectionDrafts.map(async ({ collectionUid }) => {
        const collection = findCollectionByUid(collections, collectionUid);
        if (!collection) return;

        const collectionRootToSave = transformCollectionRootToSave(collection);
        const brunoConfigToSave = collection.draft?.brunoConfig;

        // In yml both calls rewrite the single opencollection.yml (root + config), unlike bru where they
        // write collection.bru and bruno.json. Pass the same draft-aware data to both and await sequentially.
        await ipcRenderer.invoke(
          'renderer:save-collection-root',
          collection.pathname,
          collectionRootToSave,
          brunoConfigToSave || collection.brunoConfig
        );

        if (brunoConfigToSave) {
          await ipcRenderer.invoke(
            'renderer:update-bruno-config',
            brunoConfigToSave,
            collection.pathname,
            collectionRootToSave
          );
        }

        dispatch(saveCollectionDraft({ collectionUid }));
      })
    );
  } catch (err) {
    toast.error('Failed to save collection settings!');
    throw err;
  }
};

export const saveMultipleFolders = (folderDrafts) => (dispatch, getState) => {
  const state = getState();
  const { collections } = state.collections;

  return new Promise((resolve, reject) => {
    const savePromises = [];

    each(folderDrafts, (folderDraft) => {
      const collection = findCollectionByUid(collections, folderDraft.collectionUid);
      const folder = collection ? findItemInCollection(collection, folderDraft.folderUid) : null;

      if (collection && folder) {
        const folderRootToSave = transformFolderRootToSave(folder);
        const folderData = {
          name: folder.name,
          folderPathname: folder.pathname,
          collectionPathname: collection.pathname,
          root: folderRootToSave
        };

        const { ipcRenderer } = window;
        const savePromise = ipcRenderer
          .invoke('renderer:save-folder-root', folderData)
          .then(() => {
            if (folder.draft) {
              dispatch(saveFolderDraft({ collectionUid: folderDraft.collectionUid, folderUid: folderDraft.folderUid }));
            }
          });

        savePromises.push(savePromise);
      }
    });

    Promise.all(savePromises)
      .then(resolve)
      .catch((err) => {
        toast.error('Failed to save folder settings!');
        reject(err);
      });
  });
};

export const saveAllWorkspaceDrafts = () => async (dispatch, getState) => {
  const state = getState();
  const { workspaces, activeWorkspaceUid } = state.workspaces;
  const { collectionDrafts, folderDrafts, requestDrafts, fileDrafts, environmentDrafts, transientRequestDrafts } = getWorkspaceDrafts({
    collections: state.collections.collections,
    workspaces,
    activeWorkspace: workspaces.find((w) => w.uid === activeWorkspaceUid)
  });

  const saves = [];

  if (collectionDrafts.length > 0) {
    saves.push(dispatch(saveMultipleCollections(collectionDrafts)));
  }
  if (folderDrafts.length > 0) {
    saves.push(dispatch(saveMultipleFolders(folderDrafts)));
  }
  const requestDraftsByCollection = new Map();
  requestDrafts.forEach((draft) => {
    if (!requestDraftsByCollection.has(draft.collectionUid)) {
      requestDraftsByCollection.set(draft.collectionUid, []);
    }
    requestDraftsByCollection.get(draft.collectionUid).push(draft);
  });
  requestDraftsByCollection.forEach((collectionRequestDrafts, collectionUid) => {
    saves.push(
      dispatch(saveMultipleRequests(collectionRequestDrafts))
        .then(() => {
          const savedCollection = findCollectionByUid(getState().collections.collections, collectionUid);
          const submittedUids = new Set(collectionRequestDrafts.map((draft) => draft.uid));
          const itemUids = flattenItems(savedCollection ? savedCollection.items : [])
            .filter((item) => submittedUids.has(item.uid) && !item.draft)
            .map((item) => item.uid);
          dispatch(clearExampleEditModesForItems({ itemUids }));
        })
    );
  });
  fileDrafts.forEach(({ content, itemUid, collectionUid }) => {
    saves.push(
      dispatch(saveFile(content, itemUid, collectionUid, true)).catch((err) => {
        toast.error(err?.message || 'Failed to save file!');
        throw err;
      })
    );
  });
  environmentDrafts.forEach(({ variables, environmentUid, collectionUid }) => {
    saves.push(
      dispatch(saveEnvironment(variables, environmentUid, collectionUid))
        .then(() => {
          const collection = findCollectionByUid(getState().collections.collections, collectionUid);
          const currentDraft = collection ? collection.environmentsDraft : null;
          if (currentDraft && currentDraft.environmentUid === environmentUid && isEqual(currentDraft.variables, variables)) {
            dispatch(clearEnvironmentsDraft({ collectionUid }));
          }
        })
        .catch((err) => {
          toast.error(isEnvironmentValidationError(err) ? err.message : 'Failed to save environment');
          throw err;
        })
    );
  });

  if (saves.length > 0) {
    const results = await Promise.allSettled(saves);
    if (results.every((result) => result.status === 'fulfilled')) {
      toast.success('Changes saved successfully');
    }
  }

  transientRequestDrafts.forEach((draft) => {
    dispatch(saveRequest(draft.uid, draft.collectionUid, true)).catch(() => null);
  });
};

export const sendCollectionOauth2Request = (collectionUid, itemUid) => (dispatch, getState) => {
  const state = getState();
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);

    // add selected global env variables to the collection object
    const globalEnvironmentVariables = getGlobalEnvironmentVariables({
      globalEnvironments,
      activeGlobalEnvironmentUid
    });
    collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
    collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });

    const environment = resolveEnvironmentInheritance({
      environments: collectionCopy.environments,
      targetEnvironment: findEnvironmentInCollection(collectionCopy, collection.activeEnvironmentUid)
    });

    _sendCollectionOauth2Request(collectionCopy, environment, collectionCopy.runtimeVariables)
      .then((response) => {
        if (response?.data?.error) {
          toast.error(response?.data?.error);
        } else {
          toast.success('Request made successfully');
        }
        return response;
      })
      .then(resolve)
      .catch((err) => {
        toast.error(err.message);
      });
  });
};

export const wsConnectOnly = (item, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise(async (resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);

    const itemCopy = cloneDeep(item);

    const requestUid = uuid();
    itemCopy.requestUid = requestUid;

    const globalEnvironmentVariables = getGlobalEnvironmentVariables({
      globalEnvironments,
      activeGlobalEnvironmentUid
    });
    collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
    collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });

    const environment = resolveEnvironmentInheritance({
      environments: collectionCopy.environments,
      targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
    });

    // WS connect does not run user scripts — no baseline to clear.

    connectWS(itemCopy, collectionCopy, environment, collectionCopy.runtimeVariables, { connectOnly: true })
      .then(resolve)
      .catch((err) => {
        toast.error(err.message);
      });
  });
};

/**
 * Extract prompt variables from a request, collection, and environment variables.
 * Tries to respect the hierarchy of the variables and avoid unnecessary prompts as much as possible
 *
 * @param {*} item
 * @param {*} collection
 * @returns {Promise<Object>} A promise that resolves with the prompt variables or null if no prompt variables are found
 */
const extractPromptVariablesForRequest = async (item, collection) => {
  return new Promise(async (resolve, reject) => {
    // Ensure window contains promptForVariables function
    if (typeof window === 'undefined' || typeof window.promptForVariables !== 'function') {
      console.error('Failed to initialize prompt variables: window.promptForVariables is not available. '
        + 'This may indicate an initialization issue with the app environment.');
      return resolve(null);
    }

    const prompts = [];
    const request = item.draft?.request ?? item.request ?? {};
    const allVariables = getAllVariables(collection, item);
    const clientCertConfig = get(collection, 'brunoConfig.clientCertificates.certs', []);
    const requestTreePath = getTreePathFromCollectionToItem(collection, item);
    // Get active headers from collection, folders, and request by priority order
    const headers = mergeHeaders(collection, request, requestTreePath);
    // Get request auth or inherited auth
    const resolvedAuthRequest = resolveInheritedAuth(item, collection);

    for (const clientCert of clientCertConfig) {
      const domain = interpolateUrl({ url: clientCert?.domain, variables: allVariables });

      if (domain) {
        const hostRegex = '^(https:\\/\\/|grpc:\\/\\/|grpcs:\\/\\/)?' + domain.replaceAll('.', '\\.').replaceAll('*', '.*');
        const requestUrl = interpolateUrl({ url: request.url, variables: allVariables });
        if (requestUrl.match(hostRegex)) {
          prompts.push(...extractPromptVariables(clientCert));
        }
      }
    }

    // Attempt to extract unique prompt variables from anywhere in the request and environment variables.
    prompts.push(...extractPromptVariables(allVariables));
    prompts.push(...extractPromptVariables(request.body?.[request.body.mode]));
    prompts.push(...extractPromptVariables(headers));
    prompts.push(...extractPromptVariables(request.params));
    prompts.push(...extractPromptVariables(resolvedAuthRequest.auth));
    prompts.push(...extractPromptVariables(request.url));

    // Remove duplicates
    const uniquePrompts = Array.from(new Set(prompts));

    // If no prompt variables are found, return null
    if (!uniquePrompts?.length) {
      return resolve(null);
    }

    try {
      // Prompt user for values if any prompt variables are found
      const userValues = await window.promptForVariables(uniquePrompts);
      const promptVariables = {};
      // Populate runtimeVariables with user input for prompt variables
      for (const prompt of uniquePrompts) {
        promptVariables[`?${prompt}`] = userValues[prompt] ?? '';
      }

      return resolve(promptVariables);
    } catch (error) {
      return reject(error);
    }
  });
};

export const sendRequest = (item, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const itemUid = item?.uid;

  return new Promise(async (resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    if (item.response?.stream?.running && item.cancelTokenUid) {
      await dispatch(cancelRequest(item.cancelTokenUid, item, collection));
    }

    const collectionCopy = cloneDeep(collection);

    const itemCopy = cloneDeep(item);

    // add selected global env variables to the collection object
    const globalEnvironmentVariables = getGlobalEnvironmentVariables({
      globalEnvironments,
      activeGlobalEnvironmentUid
    });
    collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
    collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });
    collectionCopy.globalEnvironment = getGlobalEnvironmentIdentity({ globalEnvironments, activeGlobalEnvironmentUid });

    const requestUid = uuid();
    itemCopy.requestUid = requestUid;

    try {
      const promptVariables = await extractPromptVariablesForRequest(itemCopy, collectionCopy);
      collectionCopy.promptVariables = promptVariables ?? {};
    } catch (error) {
      if (error === 'cancelled') {
        return resolve(); // Resolve without error if user cancels prompt
      }
      return reject(error);
    }

    dispatch(clearScriptVariableBaselines(collectionUid));

    await dispatch(
      initRunRequestEvent({
        requestUid,
        itemUid,
        collectionUid
      })
    );

    const environment = resolveEnvironmentInheritance({
      environments: collectionCopy.environments,
      targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
    });
    const isGrpcRequest = itemCopy.type === 'grpc-request';
    const isWsRequest = itemCopy.type === 'ws-request';
    if (isGrpcRequest) {
      sendGrpcRequest(itemCopy, collectionCopy, environment, collectionCopy.runtimeVariables)
        .then(resolve)
        .catch((err) => {
          toast.error(err.message);
        });
    } else if (isWsRequest) {
      const wsMessages = itemCopy.draft?.request?.body?.ws || itemCopy.request?.body?.ws || [];
      const wsSelectedMessageIndex = Math.max(0, wsMessages.findIndex((msg) => msg.selected));
      sendWsRequest(itemCopy, collectionCopy, environment, collectionCopy.runtimeVariables, wsSelectedMessageIndex)
        .then(resolve)
        .catch((err) => {
          toast.error(err.message);
        });
    } else {
      sendNetworkRequest(itemCopy, collectionCopy, environment, collectionCopy.runtimeVariables, state.workspaces.activeWorkspaceUid)
        .then((response) => {
          const { requestSent, ...responseData } = response;
          // Ensure any timestamps in the response are converted to numbers
          const serializedResponse = {
            ...responseData,
            timeline: responseData.timeline?.map((entry) => ({
              ...entry,
              timestamp: entry.timestamp instanceof Date ? entry.timestamp.getTime() : entry.timestamp
            }))
          };

          return dispatch(
            responseReceived({
              itemUid,
              collectionUid,
              response: serializedResponse
            })
          );
        })
        .then(resolve)
        .catch((err) => {
          if (err && err.message === 'Error invoking remote method \'send-http-request\': Error: Request cancelled') {
            dispatch(
              responseReceived({
                itemUid,
                collectionUid,
                response: null
              })
            );
            return;
          }

          const errorResponse = {
            status: 'Error',
            isError: true,
            error: err.message ?? 'Something went wrong',
            size: 0,
            duration: 0
          };

          dispatch(
            responseReceived({
              itemUid,
              collectionUid,
              response: errorResponse
            })
          );
        });
    }
  });
};

export const cancelRequest = (cancelTokenUid, item, collection) => (dispatch) => {
  return cancelNetworkRequest(cancelTokenUid)
    .then(() => {
      dispatch(
        requestCancelled({
          itemUid: item.uid,
          collectionUid: collection.uid
        })
      );
    })
    .catch((err) => console.log(err));
};

export const cancelRunnerExecution = (cancelTokenUid) => (dispatch) => {
  cancelNetworkRequest(cancelTokenUid).catch((err) => console.log(err));
};

export const runCollectionFolder
  = (collectionUid, folderUid, recursive, delay, tags, selectedRequestUids) => (dispatch, getState) => {
    const state = getState();
    const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    return new Promise((resolve, reject) => {
      if (!collection) {
        return reject(new Error('Collection not found'));
      }

      const collectionCopy = cloneDeep(collection);

      // add selected global env variables to the collection object
      const globalEnvironmentVariables = getGlobalEnvironmentVariables({
        globalEnvironments,
        activeGlobalEnvironmentUid
      });
      collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
      collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });
      collectionCopy.globalEnvironment = getGlobalEnvironmentIdentity({ globalEnvironments, activeGlobalEnvironmentUid });

      const folder = findItemInCollection(collectionCopy, folderUid);

      if (folderUid && !folder) {
        return reject(new Error('Folder not found'));
      }

      const environment = resolveEnvironmentInheritance({
        environments: collectionCopy.environments,
        targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
      });

      dispatch(
        resetRunResults({
          collectionUid: collection.uid
        })
      );

      const { ipcRenderer } = window;
      ipcRenderer
        .invoke(
          'renderer:run-collection-folder',
          folder,
          collectionCopy,
          environment,
          collectionCopy.runtimeVariables,
          recursive,
          delay,
          tags,
          selectedRequestUids,
          state.workspaces.activeWorkspaceUid
        )
        .then(resolve)
        .catch((err) => {
          toast.error(get(err, 'error.message') || 'Something went wrong!');
          reject(err);
        });
    });
  };

export const newFolder = (folderName, directoryName, collectionUid, itemUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const parentItem = itemUid ? findItemInCollection(collection, itemUid) : collection;
  const items = filter(parentItem.items, (i) => isItemAFolder(i) || isItemARequest(i));

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    // Resolve the parent directory: the collection root, or an existing folder.
    let parentPathname;
    if (itemUid) {
      const currentItem = findItemInCollection(collection, itemUid);
      if (!currentItem) {
        return reject(new Error('unable to find parent folder'));
      }
      parentPathname = currentItem.pathname;
    } else {
      parentPathname = collection.pathname;
    }

    const fullName = path.join(parentPathname, directoryName);
    const folderData = {
      meta: {
        name: folderName,
        seq: (items?.length ?? 0) + 1
      },
      request: {
        auth: {
          mode: 'inherit'
        }
      }
    };

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:new-folder', { pathname: fullName, folderData, format: collection.format })
      .then(resolve)
      .catch((error) => {
        toast.error('Failed to create a new folder!');
        reject(error);
      });
  });
};

export const renameItem
  = ({ newName, newFilename, itemUid, collectionUid }) =>
    (dispatch, getState) => {
      const state = getState();
      const collection = findCollectionByUid(state.collections.collections, collectionUid);

      return new Promise((resolve, reject) => {
        if (!collection) {
          return reject(new Error('Collection not found'));
        }

        const collectionCopy = cloneDeep(collection);
        const item = findItemInCollection(collectionCopy, itemUid);
        if (!item) {
          return reject(new Error('Unable to locate item'));
        }

        const { ipcRenderer } = window;

        const renameName = async () => {
          return ipcRenderer.invoke('renderer:rename-item-name', { itemPath: item.pathname, newName, collectionPathname: collection.pathname }).catch((err) => {
            toast.error('Failed to rename the item name');
            console.error(err);
            throw new Error('Failed to rename the item name');
          });
        };

        const renameFile = async () => {
          const dirname = path.dirname(item.pathname);
          let newPath = '';
          if (item.type === 'folder') {
            newPath = path.join(dirname, trim(newFilename));
          } else {
            const filename = resolveRequestFilename(newFilename, collection.format);
            newPath = path.join(dirname, filename);
          }

          return ipcRenderer
            .invoke('renderer:rename-item-filename', { oldPath: item.pathname, newPath, newName, newFilename, collectionPathname: collection.pathname })
            .catch((err) => {
              console.error(err);
              throw new Error('Failed to rename the item');
            });
        };

        let renameOperation = null;
        if (newName) renameOperation = renameName;
        if (newFilename) renameOperation = renameFile;

        if (!renameOperation) {
          resolve();
        }

        renameOperation()
          .then(() => {
            toast.success('Item renamed successfully');
            resolve();
          })
          .catch((err) => reject(err));
      });
    };

export const cloneItem = (newName, newFilename, itemUid, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      throw new Error('Collection not found');
    }
    const collectionCopy = cloneDeep(collection);
    const item = findItemInCollection(collectionCopy, itemUid);
    if (!item) {
      throw new Error('Unable to locate item');
    }

    if (isItemAFolder(item)) {
      const parentFolder = findParentItemInCollection(collection, item.uid) || collection;

      // Filename uniqueness is resolved silently by electron; no pre-check.
      set(item, 'name', newName);
      set(item, 'filename', newFilename);
      set(item, 'root.meta.name', newName);
      set(item, 'root.meta.seq', parentFolder?.items?.length + 1);

      const collectionPath = path.join(parentFolder.pathname, newFilename);

      const { ipcRenderer } = window;
      ipcRenderer.invoke('renderer:clone-folder', item, collectionPath, collection.pathname).then(resolve).catch(reject);
      return;
    }

    const parentItem = findParentItemInCollection(collectionCopy, itemUid);
    const filename = resolveRequestFilename(newFilename, collection.format);
    const itemToSave = refreshUidsInItem(transformRequestToSaveToFilesystem(item));
    set(itemToSave, 'name', trim(newName));
    set(itemToSave, 'filename', trim(filename));
    // Filename uniqueness is resolved silently by electron; no pre-check.
    // The OPEN_REQUEST task uses the path electron actually created.
    if (!parentItem) {
      const fullPathname = path.join(collection.pathname, filename);
      const { ipcRenderer } = window;
      const requestItems = filter(collection.items, (i) => i.type !== 'folder');
      itemToSave.seq = requestItems ? requestItems.length + 1 : 1;

      itemSchema
        .validate(itemToSave)
        .then((validatedItem) => ipcRenderer.invoke('renderer:new-request', fullPathname, validatedItem))
        .then((result) => {
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullPathname
            })
          );
          resolve(result);
        })
        .catch(reject);
    } else {
      const dirname = path.dirname(item.pathname);
      const fullName = path.join(dirname, filename);
      const { ipcRenderer } = window;
      const requestItems = filter(parentItem.items, (i) => i.type !== 'folder');
      itemToSave.seq = requestItems ? requestItems.length + 1 : 1;

      itemSchema
        .validate(itemToSave)
        .then((validatedItem) => ipcRenderer.invoke('renderer:new-request', fullName, validatedItem))
        .then((result) => {
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName
            })
          );
          resolve(result);
        })
        .catch(reject);
    }
  });
};

export const reserveCopyName = (collectionUid, directory, sourceName, siblings = []) => (dispatch, getState) => {
  const collection = findCollectionByUid(getState().collections.collections, collectionUid);
  const pendingNames = filter(collection.copyNameReservations, { directory }).map((reservation) => reservation.name);
  const name = nextCopyName(sourceName, [...siblings.map((sibling) => sibling.name), ...pendingNames]);
  const reservationUid = uuid();

  dispatch(addCopyNameReservation({ collectionUid, reservation: { uid: reservationUid, directory, name, pathname: null } }));

  return {
    name,
    settle: (pathname) => dispatch(settleCopyNameReservation({ collectionUid, reservationUid, pathname })),
    release: () => dispatch(removeCopyNameReservation({ collectionUid, reservationUid }))
  };
};

export const pasteItem = (targetCollectionUid, targetItemUid = null) => (dispatch, getState) => {
  const state = getState();

  const clipboardResult = brunoClipboard.read();

  if (!clipboardResult.hasData) {
    return Promise.reject(new Error('No item in clipboard'));
  }

  const targetCollection = findCollectionByUid(state.collections.collections, targetCollectionUid);

  if (!targetCollection) {
    return Promise.reject(new Error('Target collection not found'));
  }

  return new Promise(async (resolve, reject) => {
    try {
      for (const clipboardItem of clipboardResult.items) {
        const copiedItem = cloneDeep(clipboardItem);

        const targetCollectionCopy = cloneDeep(targetCollection);
        let targetItem = null;
        let targetParentPathname = targetCollection.pathname;

        // If targetItemUid is provided, we're pasting into a folder
        if (targetItemUid) {
          targetItem = findItemInCollection(targetCollectionCopy, targetItemUid);
          if (!targetItem) {
            return reject(new Error('Target folder not found'));
          }
          if (!isItemAFolder(targetItem)) {
            return reject(new Error('Target must be a folder or collection'));
          }
          targetParentPathname = targetItem.pathname;
        }

        const existingItems = targetItem ? targetItem.items : targetCollection.items;

        // Handle folder pasting
        if (isItemAFolder(copiedItem)) {
          // Display name takes the next free copy slot in the destination; electron resolves the
          // filesystem name uniqueness silently.
          const copyName = dispatch(reserveCopyName(targetCollectionUid, targetParentPathname, copiedItem.name, existingItems));
          const newName = copyName.name;
          const newFilename = sanitizeName(newName);

          set(copiedItem, 'name', newName);
          set(copiedItem, 'filename', newFilename);
          set(copiedItem, 'root.meta.name', newName);
          set(copiedItem, 'root.meta.seq', (existingItems?.length ?? 0) + 1);

          const fullPathname = path.join(targetParentPathname, newFilename);
          const { ipcRenderer } = window;

          try {
            const result = await ipcRenderer.invoke('renderer:clone-folder', copiedItem, fullPathname, targetCollection.pathname);
            copyName.settle(result.pathname);
          } catch (error) {
            copyName.release();
            throw error;
          }
        } else {
          // Handle request pasting — display name takes the next free copy slot in the destination;
          // electron resolves the filename uniqueness and returns the path actually used.
          const copyName = dispatch(reserveCopyName(targetCollectionUid, targetParentPathname, copiedItem.name, existingItems));
          const newName = copyName.name;
          const newFilename = sanitizeName(newName);

          const filename = resolveRequestFilename(newFilename, targetCollection.format);
          const itemToSave = refreshUidsInItem(transformRequestToSaveToFilesystem(copiedItem));
          set(itemToSave, 'name', trim(newName));
          set(itemToSave, 'filename', trim(filename));

          const fullPathname = path.join(targetParentPathname, filename);
          const { ipcRenderer } = window;
          const requestItems = filter(existingItems, (i) => i.type !== 'folder');
          itemToSave.seq = requestItems ? requestItems.length + 1 : 1;

          let result;
          try {
            const validatedItem = await itemSchema.validate(itemToSave);
            result = await ipcRenderer.invoke('renderer:new-request', fullPathname, validatedItem, targetCollection.format);
            copyName.settle(result.pathname);
          } catch (error) {
            copyName.release();
            throw error;
          }

          dispatch(insertTaskIntoQueue({
            uid: uuid(),
            type: 'OPEN_REQUEST',
            collectionUid: targetCollectionUid,
            itemPathname: result?.pathname || fullPathname
          }));
        }
      }

      resolve();
    } catch (error) {
      reject(error);
    }
  });
};

export const deleteItem = (itemUid, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const item = findItemInCollection(collection, itemUid);
    if (item) {
      const parentDirectoryItem = findParentItemInCollection(collection, itemUid) || collection;
      const { ipcRenderer } = window;

      ipcRenderer
        .invoke('renderer:delete-item', item.pathname, item.type, collection.pathname)
        .then(async () => {
          // Reorder items in parent directory after deletion
          if (parentDirectoryItem.items) {
            const requestAndFolderTypes = [...REQUEST_TYPES, 'folder'];
            const directoryItemsWithOnlyRequestAndFolders = parentDirectoryItem.items.filter((i) => requestAndFolderTypes.includes(i.type));
            const directoryItemsWithoutDeletedItem = directoryItemsWithOnlyRequestAndFolders.filter((i) => i.uid !== itemUid);
            const reorderedSourceItems = getReorderedItemsInSourceDirectory({
              items: directoryItemsWithoutDeletedItem
            });
            if (reorderedSourceItems?.length) {
              await dispatch(updateItemsSequences({ itemsToResequence: reorderedSourceItems, collectionUid }));
            }
          }
          resolve();
        })
        .catch((error) => reject(error));
    } else {
      return reject(new Error('Unable to locate item'));
    }
  });
};

export const sortCollections = (payload) => (dispatch) => {
  dispatch(_sortCollections(payload));
};

export const moveItem
  = ({ targetDirname, sourcePathname }) =>
    (dispatch, getState) => {
      return new Promise((resolve, reject) => {
        const { ipcRenderer } = window;

        ipcRenderer.invoke('renderer:move-item', { targetDirname, sourcePathname }).then(resolve).catch(reject);
      });
    };

export const handleMultipleCollectionItemsDrop
  = ({ targetItem, draggedItems, dropType, collectionUid }) =>
    (dispatch, getState) => {
      const state = getState();
      const collection = findCollectionByUid(state.collections.collections, collectionUid);
      const { uid: targetItemUid, pathname: targetItemPathname } = targetItem;

      // cache of directories by uid -> items array
      const directoryCache = new Map();
      const getDirectoryItems = (dir) => {
        if (!directoryCache.has(dir.uid)) {
          directoryCache.set(dir.uid, cloneDeep(dir.items));
        }
        return directoryCache.get(dir.uid);
      };

      const isDropInside = dropType === 'inside';
      const targetDir = isDropInside ? targetItem : (findParentItemInCollection(collection, targetItemUid) || collection);
      if (!directoryCache.has(targetDir.uid)) {
        directoryCache.set(targetDir.uid, cloneDeep(targetDir.items || []));
      }

      let currentTargetItemUid = targetItemUid;

      const itemsToResequenceMap = new Map();
      const trackResequence = (collUid, changedItems) => {
        if (!itemsToResequenceMap.has(collUid)) {
          itemsToResequenceMap.set(collUid, new Map());
        }
        const collMap = itemsToResequenceMap.get(collUid);
        changedItems.forEach((item) => collMap.set(item.uid, item));
      };

      return new Promise(async (resolve, reject) => {
        try {
          const { ipcRenderer } = window;
          const uidsToClose = [];

          // Moves the dragged item to a different directory (cross-folder or cross-collection),
          // then updates sequences in both the source and (if dropping above/below) target directory.
          const handleMoveToNewLocation = async ({
            draggedItem,
            draggedItemUid,
            draggedItemPathname,
            draggedItemDirectory,
            newPathname,
            sourceCollectionUid,
            sourceFormat,
            targetFormat,
            isCrossFormatMove,
            currentSourceItems,
            currentTargetItems
          }) => {
            const newDirname = path.dirname(newPathname);
            let finalNewPathname = newPathname;

            if (isCrossFormatMove && isItemARequest(draggedItem)) {
              const result = await ipcRenderer.invoke('renderer:move-item-cross-format', {
                targetDirname: newDirname,
                sourcePathname: draggedItemPathname,
                sourceFormat,
                targetFormat
              });
              finalNewPathname = result.newPathname;
            } else {
              const result = await dispatch(moveItem({
                targetDirname: newDirname,
                sourcePathname: draggedItemPathname
              }));
              // Reconcile to the path electron actually used (it may have suffixed
              // the name to resolve a collision), so the optimistic node is correct.
              if (result?.newPathname) {
                finalNewPathname = result.newPathname;
              }
            }

            // Update sequences in the source directory
            if (currentSourceItems?.length) {
              // reorder items in the source directory
              const currentSourceItemsWithoutDraggedItem = currentSourceItems.filter((i) => i.uid !== draggedItemUid);
              const reorderedSourceItems = getReorderedItemsInSourceDirectory({
                items: currentSourceItemsWithoutDraggedItem
              });

              directoryCache.set(draggedItemDirectory.uid, currentSourceItemsWithoutDraggedItem);

              if (reorderedSourceItems?.length) {
                trackResequence(sourceCollectionUid || collectionUid, reorderedSourceItems);
              }
            }

            // Update sequences in the target directory (if dropping above/below)
            if (dropType === 'above' || dropType === 'below') {
              const targetItemSequence = currentTargetItems.find((i) => i.uid === currentTargetItemUid)?.seq;
              const draggedItemWithNewPathAndSequence = {
                ...draggedItem,
                pathname: finalNewPathname,
                seq: targetItemSequence
              };
              const newTargetItems = [...currentTargetItems, draggedItemWithNewPathAndSequence];
              const reorderedTargetItems = getReorderedItemsInTargetDirectory({
                items: newTargetItems,
                targetItemUid: currentTargetItemUid,
                draggedItemUid,
                dropType
              });

              reorderedTargetItems?.forEach((reordered) => {
                const item = newTargetItems.find((i) => i.uid === reordered.uid);
                if (item) item.seq = reordered.seq;
              });
              directoryCache.set(targetDir.uid, newTargetItems);

              if (reorderedTargetItems?.length) {
                trackResequence(collectionUid, reorderedTargetItems);
              }
            }
          };

          // Reorders the dragged item within the directory it already lives in.
          const handleReorderInSameLocation = ({ draggedItemUid, currentTargetItems }) => {
            // Re-sort currentTargetItems by strict sequence so getReorderedItemsInTargetDirectory evaluates the true relative order
            const sortedTargetItems = [...currentTargetItems].sort((a, b) => a.seq - b.seq);
            const reorderedItems = getReorderedItemsInTargetDirectory({
              items: sortedTargetItems,
              targetItemUid: currentTargetItemUid,
              draggedItemUid,
              dropType
            });

            reorderedItems?.forEach((reordered) => {
              const item = currentTargetItems.find((i) => i.uid === reordered.uid);
              if (item) item.seq = reordered.seq;
            });

            directoryCache.set(targetDir.uid, currentTargetItems);

            if (reorderedItems?.length) {
              trackResequence(collectionUid, reorderedItems);
            }
          };

          for (const draggedItem of draggedItems) {
            const sourceCollectionUid = draggedItem.sourceCollectionUid;
            const isCrossCollectionMove = sourceCollectionUid && collectionUid !== sourceCollectionUid;
            const sourceCollection = isCrossCollectionMove ? findCollectionByUid(state.collections.collections, sourceCollectionUid) : collection;
            const sourceFormat = sourceCollection?.format || 'bru';
            const targetFormat = collection?.format || 'bru';
            const isCrossFormatMove = isCrossCollectionMove && sourceFormat !== targetFormat;

            const { uid: draggedItemUid, pathname: draggedItemPathname } = draggedItem;

            // Remove the dragged item from any pending resequences (from previous iterations)
            // so we don't accidentally write to its old pathname and recreate it.
            for (const collMap of itemsToResequenceMap.values()) {
              collMap.delete(draggedItemUid);
            }

            const newPathname = calculateDraggedItemNewPathname({
              draggedItem,
              targetItem,
              dropType,
              collectionPathname: collection.pathname
            });

            if (!newPathname) continue;
            if (isPathOrDescendant(targetItemPathname, draggedItemPathname)) continue;
            if (isCrossFormatMove && isItemAFolder(draggedItem)) {
              toast.error('Moving folders between collections with different formats is not supported');
              continue;
            }

            const draggedItemDirectory = findParentItemInCollection(sourceCollection, draggedItemUid) || sourceCollection;
            const isTargetTheCollection = targetItemPathname === collection.pathname;
            const isDraggedItemAtRoot = draggedItemDirectory === sourceCollection;
            if (isTargetTheCollection && isDraggedItemAtRoot && !isCrossCollectionMove) {
              continue;
            }

            const currentSourceItems = getDirectoryItems(draggedItemDirectory);
            const currentTargetItems = directoryCache.get(targetDir.uid) || [];

            if (newPathname !== draggedItemPathname) {
              await handleMoveToNewLocation({
                draggedItem,
                draggedItemUid,
                draggedItemPathname,
                draggedItemDirectory,
                newPathname,
                sourceCollectionUid,
                sourceFormat,
                targetFormat,
                isCrossFormatMove,
                currentSourceItems,
                currentTargetItems
              });
            } else {
              handleReorderInSameLocation({ draggedItemUid, currentTargetItems });
            }

            if (dropType === 'below') {
              currentTargetItemUid = draggedItemUid;
            }

            if (isCrossCollectionMove) {
              uidsToClose.push(draggedItemUid);
            }
          }

          for (const [collUid, collMap] of itemsToResequenceMap.entries()) {
            const itemsToResequence = Array.from(collMap.values());
            if (itemsToResequence.length > 0) {
              await dispatch(updateItemsSequences({ itemsToResequence, collectionUid: collUid }));
            }
          }

          if (uidsToClose.length > 0) {
            dispatch(closeTabs({ tabUids: uidsToClose }));
          }

          resolve();
        } catch (error) {
          console.error(error);
          toast.error(error?.message);
          reject(error);
        }
      });
    };

export const updateItemsSequences
  = ({ itemsToResequence, collectionUid }) =>
    (dispatch, getState) => {
      return new Promise((resolve, reject) => {
        const state = getState();
        const collection = findCollectionByUid(state.collections.collections, collectionUid);

        if (!collection) {
          return reject(new Error('Collection not found'));
        }

        const { ipcRenderer } = window;

        ipcRenderer.invoke('renderer:resequence-items', itemsToResequence, collection.pathname).then(resolve).catch(reject);
      });
    };

const parseParamsFromUrl = (requestUrl) => {
  const parts = splitOnFirst(requestUrl, '?');
  const queryParams = parseQueryParams(parts[1]);
  each(queryParams, (urlParam) => {
    urlParam.enabled = true;
    urlParam.type = 'query';
  });

  const pathParams = parsePathParams(requestUrl);
  each(pathParams, (pathParam) => {
    pathParam.enabled = true;
    pathParam.type = 'path';
  });

  return [...queryParams, ...pathParams];
};

export const newHttpRequest = (options) => (dispatch, getState) => {
  const {
    requestName,
    filename,
    requestType,
    requestUrl,
    requestMethod,
    collectionUid,
    itemUid,
    headers,
    params,
    body,
    auth,
    settings,
    requestPaneTab,
    isTransient = false,
    autoSend = false
  } = options;

  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    // Get temp directory if isTransient is true
    const tempDirectory = isTransient ? state.collections.tempDirectories?.[collectionUid] : null;

    // callers that already hold a full params list (e.g. "try" on a response example)
    // pass it explicitly so path param values are not lost to url parsing
    const parsedUrlParams = parseParamsFromUrl(requestUrl);
    const requestParams = params ?? parsedUrlParams;

    const item = {
      uid: uuid(),
      type: requestType,
      name: requestName,
      filename,
      isTransient: isTransient,
      request: {
        method: requestMethod,
        url: requestUrl,
        headers: headers ?? [],
        params: requestParams,
        body: body ?? {
          mode: 'none',
          json: null,
          text: null,
          xml: null,
          sparql: null,
          multipartForm: [],
          formUrlEncoded: [],
          file: []
        },
        vars: {
          req: [],
          res: []
        },
        assertions: [],
        auth: auth ?? {
          mode: 'inherit'
        }
      },
      settings: settings ?? cloneDeep(DEFAULT_HTTP_ITEM_SETTINGS)
    };

    // itemUid is null when we are creating a new request at the root level
    // For transient requests, itemUid is always null
    const resolvedFilename = resolveRequestFilename(filename, collection.format);

    if (isTransient) {
      // Transient requests are always created in temp directory
      const items = filter(collection.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;

      const fullName = path.join(tempDirectory, resolvedFilename);
      const { ipcRenderer } = window;

      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName,
              preview: false,
              ...(autoSend ? { autoSend: true } : {}),
              ...(requestPaneTab ? { requestPaneTab } : {})
            })
          );
          resolve();
        })
        .catch(reject);
    } else if (!itemUid) {
      // Regular request at root level
      const items = filter(collection.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;

      const fullName = path.join(collection.pathname, resolvedFilename);
      const { ipcRenderer } = window;

      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName,
              ...(requestPaneTab ? { requestPaneTab } : {})
            })
          );
          resolve();
        })
        .catch(reject);
    } else {
      const currentItem = findItemInCollection(collection, itemUid);
      if (currentItem) {
        const items = filter(currentItem.items, (i) => isItemAFolder(i) || isItemARequest(i));
        item.seq = items.length + 1;
        const fullName = path.join(currentItem.pathname, resolvedFilename);
        const { ipcRenderer } = window;
        ipcRenderer
          .invoke('renderer:new-request', fullName, item)
          .then((result) => {
            // task middleware will track this and open the new request in a new tab once request is created
            dispatch(
              insertTaskIntoQueue({
                uid: uuid(),
                type: 'OPEN_REQUEST',
                collectionUid,
                itemPathname: result?.pathname || fullName,
                ...(requestPaneTab ? { requestPaneTab } : {})
              })
            );
            resolve();
          })
          .catch(reject);
      }
    }
  });
};

export const newGrpcRequest = (params) => (dispatch, getState) => {
  const { requestName, filename, requestUrl, collectionUid, body, auth, headers, itemUid, isTransient = false } = params;

  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    // Get temp directory if isTransient is true
    const tempDirectory = isTransient ? state.collections.tempDirectories?.[collectionUid] : null;

    // do we need to handle query, path params for grpc requests?
    // skipping for now

    const item = {
      uid: uuid(),
      name: requestName,
      filename,
      type: 'grpc-request',
      isTransient: isTransient,
      headers: headers ?? [],
      request: {
        url: requestUrl,
        body: body ?? {
          mode: 'grpc',
          grpc: [
            {
              name: 'message 1',
              content: '{}'
            }
          ]
        },
        auth: auth ?? {
          mode: 'inherit'
        },
        vars: {
          req: [],
          res: []
        },
        script: {
          beforeCallStart: null,
          beforeMessageSend: null,
          afterMessageReceive: null,
          afterCallEnd: null
        },
        assertions: [],
        tests: null
      }
    };

    // itemUid is null when we are creating a new request at the root level
    // For transient requests, itemUid is always null
    const resolvedFilename = resolveRequestFilename(filename, collection.format);

    if (isTransient) {
      // Transient requests are always created in temp directory
      const items = filter(collection.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;
      const fullName = path.join(tempDirectory, resolvedFilename);
      const { ipcRenderer } = window;
      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName,
              preview: false
            })
          );
          resolve();
        })
        .catch(reject);
    } else {
      // Regular request (can be at root or in a folder)
      const parentItem = itemUid ? findItemInCollection(collection, itemUid) : collection;

      if (!parentItem) {
        return reject(new Error('Parent item not found'));
      }

      const items = filter(parentItem.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;
      const fullName = path.join(parentItem.pathname, resolvedFilename);
      const { ipcRenderer } = window;
      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName
            })
          );
          resolve();
        })
        .catch(reject);
    }
  });
};

export const newWsRequest = (params) => (dispatch, getState) => {
  const { requestName, requestMethod, filename, requestUrl, collectionUid, body, auth, headers, itemUid, isTransient = false } = params;

  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    // Get temp directory if isTransient is true
    const tempDirectory = isTransient ? state.collections.tempDirectories?.[collectionUid] : null;

    const item = {
      uid: uuid(),
      name: requestName,
      filename,
      type: 'ws-request',
      isTransient: isTransient,
      headers: headers ?? [],
      request: {
        url: requestUrl,
        method: requestMethod,
        params: [],
        body: body ?? {
          mode: 'ws',
          ws: [
            {
              uid: uuid(),
              name: 'message 1',
              type: 'json',
              content: ''
            }
          ]
        },
        auth: auth ?? {
          mode: 'inherit'
        },
        vars: {
          req: [],
          res: []
        },
        script: {
          req: null,
          res: null
        },
        assertions: [],
        tests: null
      }
    };

    // itemUid is null when we are creating a new request at the root level
    // For transient requests, itemUid is always null
    const resolvedFilename = resolveRequestFilename(filename, collection.format);

    if (isTransient) {
      // Transient requests are always created in temp directory
      const items = filter(collection.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;
      const fullName = path.join(tempDirectory, resolvedFilename);
      const { ipcRenderer } = window;
      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName,
              preview: false
            })
          );
          resolve();
        })
        .catch(reject);
    } else {
      // Regular request (can be at root or in a folder)
      const parentItem = itemUid ? findItemInCollection(collection, itemUid) : collection;

      if (!parentItem) {
        return reject(new Error('Parent item not found'));
      }

      const items = filter(parentItem.items, (i) => isItemAFolder(i) || isItemARequest(i));
      item.seq = items.length + 1;
      const fullName = path.join(parentItem.pathname, resolvedFilename);
      const { ipcRenderer } = window;
      ipcRenderer
        .invoke('renderer:new-request', fullName, item)
        .then((result) => {
          // task middleware will track this and open the new request in a new tab once request is created
          dispatch(
            insertTaskIntoQueue({
              uid: uuid(),
              type: 'OPEN_REQUEST',
              collectionUid,
              itemPathname: result?.pathname || fullName
            })
          );
          resolve();
        })
        .catch(reject);
    }
  });
};

/**
 * "Try" a saved response example: opens a transient request built from the example's
 * request (method, url, params, headers, body) in a focused tab and sends it immediately.
 */
export const tryResponseExample = ({ itemUid, collectionUid, exampleUid }) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) {
    return Promise.reject(new Error('Collection not found'));
  }

  const item = findItemInCollection(collection, itemUid);
  if (!item) {
    return Promise.reject(new Error('Request not found'));
  }

  const examples = item.draft ? get(item, 'draft.examples', []) : get(item, 'examples', []);
  const example = find(examples, (e) => e.uid === exampleUid);
  if (!example) {
    return Promise.reject(new Error('Example not found'));
  }

  const requestType = example.type || item.type;

  const exampleRequest = example.request || {};
  if (!exampleRequest.url) {
    return Promise.reject(new Error('The example has no request URL to try'));
  }

  const requestName = generateTransientRequestName(collection);
  const filename = sanitizeName(requestName);

  return dispatch(
    newHttpRequest({
      requestName,
      filename,
      requestType,
      requestUrl: exampleRequest.url,
      requestMethod: exampleRequest.method || item.request?.method || 'GET',
      collectionUid,
      itemUid: null,
      isTransient: true,
      autoSend: true,
      headers: exampleRequest.headers || [],
      params: exampleRequest.params || [],
      ...(exampleRequest.body ? { body: exampleRequest.body } : {})
    })
  );
};

/**
 * Opens a URL clicked inside a CodeMirror editor (see utils/codemirror/linkAware.js) as a new
 * transient request in the same collection. `requestType` is decided by the caller - either the
 * type of the request tab the link was clicked from, or the collection's presets when clicked
 * from collection/folder settings.
 */
export const openLinkedRequest = ({ url, collectionUid, requestType }) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection || !url) {
    return Promise.reject(new Error('Collection not found'));
  }

  const requestName = generateTransientRequestName(collection);
  const filename = sanitizeName(requestName);

  if (requestType === 'grpc-request') {
    return dispatch(
      newGrpcRequest({ requestName, filename, requestUrl: url, collectionUid, itemUid: null, isTransient: true })
    );
  }

  if (requestType === 'ws-request') {
    return dispatch(
      newWsRequest({
        requestName,
        requestMethod: 'ws',
        filename,
        requestUrl: url,
        collectionUid,
        itemUid: null,
        isTransient: true
      })
    );
  }

  const isGraphqlRequest = requestType === 'graphql-request';
  const isPutObject = !isGraphqlRequest && isPutObjectPresignedUrl(url);

  return dispatch(
    newHttpRequest({
      requestName,
      filename,
      requestType, // 'http-request' | 'graphql-request'
      requestUrl: url,
      requestMethod: isGraphqlRequest ? 'POST' : (isPutObject ? 'PUT' : 'GET'),
      collectionUid,
      itemUid: null,
      isTransient: true,
      auth: { mode: 'none' },
      settings: { encodeUrl: false },
      ...(isGraphqlRequest ? { body: { mode: 'graphql', graphql: { query: '', variables: '' } } } : {}),
      ...(isPutObject ? { requestPaneTab: 'body' } : {})
    })
  );
};

const DEFAULT_APP_STARTER = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>App</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 1rem; }
    button { padding: 6px 10px; cursor: pointer; }
    pre { background: #f6f7f9; padding: 8px; border-radius: 4px; overflow: auto; }
    body.dark { color: #e0e0e0; }
    body.dark pre { background: #1f2123; }
  </style>
</head>
<body>
  <h2>Hello from a Bruno app</h2>
  <p>This app can list request in the collection.</p>
  <button id="refresh">List requests</button>
  <pre id="out">click "List requests"</pre>
  <script>
    const out = document.getElementById('out');
    document.getElementById('refresh').addEventListener('click', async () => {
      const requests = await bru.ctx.listRequests();
      out.textContent = requests.map(r => \`\${r.method || r.type}  \${r.name}\`).join('\\n') || '(no requests)';
    });
  </script>
</body>
</html>
`;

export const newApp = (params) => (dispatch, getState) => {
  const { appName, filename, collectionUid, itemUid } = params;

  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const item = {
      uid: uuid(),
      type: 'app',
      name: appName,
      filename,
      app: { code: '' },
      settings: {}
    };

    const resolvedFilename = resolveRequestFilename(filename, collection.format);

    const selectedItem = itemUid ? findItemInCollection(collection, itemUid) : null;
    let parent = collection;
    if (selectedItem) {
      parent = isItemAFolder(selectedItem)
        ? selectedItem
        : (findParentItemInCollection(collection, selectedItem.uid) || collection);
    }
    const parentPath = parent.pathname;
    const siblings = parent.items || [];

    const orderableSiblings = filter(
      siblings,
      (i) => isItemAFolder(i) || isItemARequest(i) || i.type === 'app'
    );
    item.seq = orderableSiblings.length + 1;

    const fullName = path.join(parentPath, resolvedFilename);
    const { ipcRenderer } = window;

    ipcRenderer
      .invoke('renderer:new-request', fullName, item)
      .then((result) => {
        dispatch(
          insertTaskIntoQueue({
            uid: uuid(),
            type: 'OPEN_REQUEST',
            collectionUid,
            // Use the path the handler actually wrote (it silently suffixes on a
            // filename collision), not the optimistic pre-suffix path.
            itemPathname: result?.pathname || fullName
          })
        );
        resolve();
      })
      .catch(reject);
  });
};

export const loadGrpcMethodsFromReflection = (item, collectionUid, url) => async (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;

  return new Promise(async (resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const itemCopy = cloneDeep(item);
    const requestItem = itemCopy.draft ? itemCopy.draft : itemCopy;
    requestItem.request.url = url;
    const collectionCopy = cloneDeep(collection);
    const globalEnvironmentVariables = getGlobalEnvironmentVariables({
      globalEnvironments,
      activeGlobalEnvironmentUid
    });
    collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
    collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });
    const environment = resolveEnvironmentInheritance({
      environments: collectionCopy.environments,
      targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
    });
    const runtimeVariables = collectionCopy.runtimeVariables;

    try {
      const promptVariables = await extractPromptVariablesForRequest(itemCopy, collectionCopy);
      if (promptVariables) {
        collectionCopy.promptVariables = promptVariables;
      }
    } catch (error) {
      if (error === 'cancelled') {
        return resolve(); // Resolve without error if user cancels prompt
      }
      return reject(error);
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('grpc:load-methods-reflection', {
        request: requestItem,
        collection: collectionCopy,
        environment,
        runtimeVariables
      })
      .then(resolve)
      .catch(reject);
  });
};

export const generateGrpcurlCommand = (item, collectionUid) => async (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const itemCopy = cloneDeep(item);
    const collectionCopy = cloneDeep(collection);

    const globalEnvironmentVariables = getGlobalEnvironmentVariables({
      globalEnvironments,
      activeGlobalEnvironmentUid
    });
    collectionCopy.globalEnvironmentVariables = globalEnvironmentVariables;
    collectionCopy.globalEnvironmentName = getGlobalEnvironmentName({ globalEnvironments, activeGlobalEnvironmentUid });
    const environment = resolveEnvironmentInheritance({
      environments: collectionCopy.environments,
      targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
    });
    const runtimeVariables = collectionCopy.runtimeVariables;

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('grpc:generate-grpcurl', { request: itemCopy, collection: collectionCopy, environment, runtimeVariables })
      .then(resolve)
      .catch(reject);
  });
};

export const addEnvironment = (name, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:create-environment', collection.pathname, name)
      .then(
        dispatch(
          updateLastAction({
            collectionUid,
            lastAction: {
              type: 'ADD_ENVIRONMENT',
              payload: name
            }
          })
        )
      )
      .then(resolve)
      .catch(reject);
  });
};

export const importEnvironment = ({ name, variables, color, extends: inheritedEnvironmentName, collectionUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const sanitizedName = sanitizeName(name);

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:create-environment', collection.pathname, sanitizedName, variables, color, inheritedEnvironmentName)
      .then(
        dispatch(
          updateLastAction({
            collectionUid,
            lastAction: {
              type: 'ADD_ENVIRONMENT',
              payload: sanitizedName
            }
          })
        )
      )
      .then(resolve)
      .catch(reject);
  });
};

export const copyEnvironment = (name, baseEnvUid, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const baseEnv = findEnvironmentInCollection(collection, baseEnvUid);
    if (!collection) {
      return reject(new Error('Environment not found'));
    }

    const sanitizedName = sanitizeName(name);

    const { ipcRenderer } = window;

    const variablesToCopy = baseEnv.variables || [];

    ipcRenderer
      .invoke('renderer:create-environment', collection.pathname, sanitizedName, variablesToCopy, undefined, baseEnv.extends)
      .then(
        dispatch(
          updateLastAction({
            collectionUid,
            lastAction: {
              type: 'ADD_ENVIRONMENT',
              payload: sanitizedName
            }
          })
        )
      )
      .then(resolve)
      .catch(reject);
  });
};

export const renameEnvironment = (newName, environmentUid, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);
    const environment = findEnvironmentInCollection(collectionCopy, environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    const sanitizedName = sanitizeName(newName);
    const oldName = environment.name;
    environment.name = sanitizedName;

    const { ipcRenderer } = window;
    environmentSchema
      .validate(environment)
      .then(() => ipcRenderer.invoke('renderer:rename-environment', collection.pathname, oldName, sanitizedName))
      .then(resolve)
      .catch(reject);
  });
};

export const deleteEnvironment = (environmentUid, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);

    const environment = findEnvironmentInCollection(collectionCopy, environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:delete-environment', collection.pathname, environment.name)
      .then(resolve)
      .catch(reject);
  });
};

export const saveEnvironment = (variables, environmentUid, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);
    const environment = findEnvironmentInCollection(collectionCopy, environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    // Guarded here rather than only in the editor panes, because cmd+S, autosave and the
    // save-all-drafts hotkey reach this thunk directly and `environmentSchema` accepts any name.
    const invalidNames = getInvalidVariableNames(variables);
    if (invalidNames.length > 0) {
      return reject(new Error(invalidVariableNamesError(invalidNames)));
    }

    if (writesCollidingSecrets(variables, environment.variables)) {
      return reject(new Error(DUPLICATE_SECRET_NAMES_ERROR));
    }

    environment.variables = variables;

    const { ipcRenderer } = window;

    environmentSchema
      .validate(environment)
      .then((validatedEnvironment) => ipcRenderer.invoke('renderer:save-environment', collection.pathname, validatedEnvironment))
      .then(() => {
        dispatch(_saveEnvironment({ variables, environmentUid, collectionUid }));
      })
      .then(resolve)
      .catch(reject);
  });
};

export const updateEnvironmentColor = (environmentUid, color, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);
    const environment = findEnvironmentInCollection(collectionCopy, environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    environment.color = color;
    const { ipcRenderer } = window;
    ipcRenderer.invoke('renderer:update-environment-color', collection.pathname, environment.name, color)
      .then(() => {
        dispatch(_updateEnvironmentColor({ environmentUid, color, collectionUid }));
        resolve();
      })
      .catch(reject);
  });
};

export const saveEnvironmentExtends = ({ environmentUid, inheritedEnvironmentName, collectionUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const environment = findEnvironmentInCollection(collection, environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:save-environment-extends', collection.pathname, environment.name, inheritedEnvironmentName)
      .then(() => {
        dispatch(_saveEnvironmentExtends({ environmentUid, collectionUid, extends: inheritedEnvironmentName }));
        resolve();
      })
      .catch(reject);
  });
};

/**
 * Update a variable value directly in the file without affecting draft state
 * @param {string} pathname - File path
 * @param {Object} variable - Variable object with uid, name, value, type, enabled
 * @param {string} scopeType - Type of scope ('request', 'folder', 'collection')
 * @param {string} collectionUid - Collection UID
 * @param {string} itemUid - Item/Folder UID (for request/folder)
 */
const updateVariableInFile = (pathname, variable, scopeType, collectionUid, itemUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;

    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);

    ipcRenderer
      .invoke('renderer:update-variable-in-file', pathname, variable, scopeType, collectionCopy.root, collectionCopy.format)
      .then(() => {
        // Update Redux state to reflect the change
        if (scopeType === 'request') {
          dispatch({
            type: 'collections/updateRequestVarValue',
            payload: { collectionUid, itemUid, variable }
          });
        } else if (scopeType === 'folder') {
          dispatch({
            type: 'collections/updateFolderVarValue',
            payload: { collectionUid, folderUid: itemUid, variable }
          });
        } else if (scopeType === 'collection') {
          dispatch({
            type: 'collections/updateCollectionVarValue',
            payload: { collectionUid, variable }
          });
        }

        resolve();
      })
      .catch(reject);
  });
};

/**
 * Helper: Execute update action with toast notification
 * @param {Function} action - The action to dispatch
 * @param {string} successMessage - Success toast message
 * @returns {Promise}
 */
const executeVariableUpdate = (dispatch, action, successMessage) => {
  return dispatch(action)
    .then(() => {
      toast.success(successMessage);
    });
};

/**
 * @returns {{ variable: Object|undefined, updatedVariables: Array }} `variable` is the pre-existing
 *   entry that was updated, or undefined when a new one was appended instead.
 */
const withDataType = (variable, dataType) => {
  const next = { ...variable };

  if (dataType === undefined) {
    return next;
  }

  if (dataType === 'string') {
    delete next.dataType;
  } else {
    next.dataType = dataType;
  }

  return next;
};

const resolveOrCreateEnabledVariable = (variables, variableName, newValue, secret, dataType) => {
  const variable = resolveEnabledVariable(variables, variableName);
  const newVariable = withDataType(
    { uid: uuid(), name: variableName, value: newValue, type: 'text', enabled: true, secret: !!secret },
    dataType
  );

  const updatedVariables = variable
    ? variables.map((v) =>
        v.uid === variable.uid ? withDataType({ ...v, value: newValue, secret: v.secret || !!secret }, dataType) : v
      )
    : [...(variables || []), newVariable];

  return { variable, updatedVariables };
};

/** The environment and its variables, taken from the unsaved draft when one exists. */
const getEnvironmentWithDraftVariables = (state, collection, environmentScope, environmentUid) => {
  const isGlobal = environmentScope === VARIABLE_ADD_SCOPES.GLOBAL;
  const environments = isGlobal ? state.globalEnvironments.globalEnvironments : collection?.environments;
  const draft = isGlobal ? state.globalEnvironments.globalEnvironmentDraft : collection?.environmentsDraft;

  const environment = find(environments, (env) => env.uid === environmentUid);
  const hasDraft = draft?.environmentUid === environmentUid;
  return { environment, hasDraft, variables: hasDraft ? draft.variables : environment?.variables };
};

/** Applies `update` to the environment variables, saves them, and clears the draft so it can't undo the change. */
const updateEnvironmentVariables = ({ collection, environmentScope, environmentUid, update }) => (dispatch, getState) => {
  const { environment, hasDraft, variables } = getEnvironmentWithDraftVariables(getState(), collection, environmentScope, environmentUid);
  if (!environment) {
    return Promise.reject(new Error('Environment not found'));
  }

  let updatedVariables;
  try {
    updatedVariables = update(variables || [], environment);
  } catch (error) {
    return Promise.reject(error);
  }

  const isGlobal = environmentScope === VARIABLE_ADD_SCOPES.GLOBAL;
  const save = isGlobal
    ? dispatch(saveGlobalEnvironment({ variables: updatedVariables, environmentUid }))
    : dispatch(saveEnvironment(updatedVariables, environmentUid, collection.uid));

  return save.then(() => {
    if (hasDraft) {
      dispatch(isGlobal ? clearGlobalEnvironmentDraft() : clearEnvironmentsDraft({ collectionUid: collection.uid }));
    }
  });
};

/** Adds a new secret to the active global or collection environment. Rejects a name that already exists there. */
export const addSecretToEnvironment = ({ collectionUid, environmentScope, name, value }) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  const environmentUid = environmentScope === VARIABLE_ADD_SCOPES.GLOBAL
    ? state.globalEnvironments.activeGlobalEnvironmentUid
    : collection?.activeEnvironmentUid;

  if (!environmentUid) {
    return Promise.reject(new Error('No environment selected'));
  }

  return dispatch(updateEnvironmentVariables({
    collection,
    environmentScope,
    environmentUid,
    update: (variables, environment) => {
      if (variables.some((variable) => variable.name === name && variable.secret)) {
        throw new Error(`"${name}" already exists in ${environment.name}`);
      }
      return resolveOrCreateEnabledVariable(variables, name, value, true).updatedVariables;
    }
  }));
};

/** Sets `secret: true` on one environment row and keeps its value. */
export const markEnvironmentVariableAsSecret = ({ collectionUid, environmentScope, environmentUid, variableUid }) => (dispatch, getState) => (
  dispatch(updateEnvironmentVariables({
    collection: findCollectionByUid(getState().collections.collections, collectionUid),
    environmentScope,
    environmentUid,
    update: (variables) => {
      if (!variables.some((variable) => variable.uid === variableUid)) {
        throw new Error('Variable not found');
      }
      return variables.map((variable) => (variable.uid === variableUid ? { ...variable, secret: true } : variable));
    }
  }))
);

/** Deletes a request, folder or collection var from its owner's draft. */
export const removeVariableFromScope = ({ collectionUid, scope, ownerUid, variableUid }) => (dispatch) => {
  if (scope === VARIABLE_ADD_SCOPES.REQUEST) {
    dispatch(deleteVar({ collectionUid, itemUid: ownerUid, type: 'request', varUid: variableUid }));
  } else if (scope === VARIABLE_ADD_SCOPES.FOLDER) {
    dispatch(deleteFolderVar({ collectionUid, folderUid: ownerUid, type: 'request', varUid: variableUid }));
  } else {
    dispatch(deleteCollectionVar({ collectionUid, type: 'request', varUid: variableUid }));
  }
};

/**
 * Update a variable value in its detected scope (inline editing)
 * @param {string} variableName - Name of the variable to update
 * @param {string} newValue - New value for the variable
 * @param {Object} scopeInfo - Scope information from getVariableScope()
 * @param {string} collectionUid - Collection UID
 */
export const updateVariableInScope = (variableName, newValue, scopeInfo, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const announceSaved = (existingVariable) => {
      toast.success(`Variable "${variableName}" ${existingVariable ? 'updated' : 'created'}`);
    };

    if (!scopeInfo || !variableName) {
      return reject(new Error('Invalid scope information or variable name'));
    }

    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    try {
      const { type, data } = scopeInfo;

      // Handle read-only variables early. These reject with the message the user should see — the
      // caller surfaces every rejection from here, so toasting as well would double up.
      if (type === 'process.env') {
        return reject(new Error('Process environment variables cannot be edited'));
      }

      if (type === 'runtime') {
        return reject(new Error('Runtime variables are set by scripts and cannot be edited'));
      }

      // Validate collection for non-global scopes
      if (type !== 'global' && !collection) {
        return reject(new Error('Collection not found'));
      }

      switch (type) {
        case 'environment': {
          const environment = findEnvironmentInCollection(collection, data.environment?.uid);

          if (!environment) {
            return reject(new Error('Environment not found'));
          }

          const { variable, updatedVariables } = resolveOrCreateEnabledVariable(environment.variables, variableName, newValue, data.secret, data.dataType);

          // not pre-resolving a secret-name collision here
          // saveEnvironment's writesCollidingSecrets guard rejects it instead.
          return dispatch(saveEnvironment(updatedVariables, environment.uid, collectionUid))
            .then(() => announceSaved(variable))
            .then(resolve)
            .catch(reject);
        }

        case 'collection': {
          const { variable } = data;

          if (variable) {
            // Update existing variable in draft
            dispatch(updateCollectionVar({
              collectionUid,
              type: 'request',
              var: { ...variable, value: newValue, dataType: data.dataType }
            }));
          } else {
            // Create new variable in draft with actual values
            dispatch(addCollectionVar({
              collectionUid,
              type: 'request',
              var: { name: variableName, value: newValue, enabled: true, dataType: data.dataType }
            }));
          }

          // Save collection root to persist the changes
          return dispatch(saveCollectionSettings(collectionUid, null, true))
            .then(() => announceSaved(variable))
            .then(resolve)
            .catch(reject);
        }

        case 'folder': {
          const { folder, variable } = data;

          if (variable) {
            // Update existing variable in draft
            dispatch(updateFolderVar({
              collectionUid,
              folderUid: folder.uid,
              type: 'request',
              var: { ...variable, value: newValue, dataType: data.dataType }
            }));
          } else {
            // Create new variable in draft with actual values
            dispatch(addFolderVar({
              collectionUid,
              folderUid: folder.uid,
              type: 'request',
              var: { name: variableName, value: newValue, enabled: true, dataType: data.dataType }
            }));
          }

          // Save folder root to persist the changes
          return dispatch(saveFolderRoot(collectionUid, folder.uid, true))
            .then(() => announceSaved(variable))
            .then(resolve)
            .catch(reject);
        }

        case 'request': {
          const { item, variable } = data;

          if (variable) {
            // Update existing variable in draft
            dispatch(updateVar({
              collectionUid,
              itemUid: item.uid,
              type: 'request',
              var: { ...variable, value: newValue, dataType: data.dataType }
            }));
          } else {
            // Create new variable in draft with actual values
            dispatch(addVar({
              collectionUid,
              itemUid: item.uid,
              type: 'request',
              var: { name: variableName, value: newValue, local: false, enabled: true, dataType: data.dataType }
            }));
          }

          // Save request to persist the changes
          return dispatch(saveRequest(item.uid, collectionUid, true))
            .then(() => announceSaved(variable))
            .then(resolve)
            .catch(reject);
        }

        case 'global': {
          const globalEnvironments = state.globalEnvironments?.globalEnvironments || [];
          const activeGlobalEnvUid = state.globalEnvironments?.activeGlobalEnvironmentUid;

          if (!activeGlobalEnvUid) {
            return reject(new Error('No active global environment'));
          }

          const environment = globalEnvironments.find((env) => env.uid === activeGlobalEnvUid);

          if (!environment) {
            return reject(new Error('Global environment not found'));
          }

          const { variable, updatedVariables } = resolveOrCreateEnabledVariable(environment.variables, variableName, newValue, data.secret, data.dataType);

          // Deliberately not pre-resolving a secret-name collision here.
          // saveEnvironment's writesCollidingSecrets guard rejects it instead
          return dispatch(saveGlobalEnvironment({
            variables: updatedVariables,
            environmentUid: activeGlobalEnvUid
          }))
            .then(() => announceSaved(variable))
            .then(resolve)
            .catch(reject);
        }
        case 'pathParam': {
          const { item } = data;
          const params = item.draft ? get(item, 'draft.request.params', []) : get(item, 'request.params', []);
          const pathParam = params.find((p) => p.type === 'path' && p.name === variableName);

          if (pathParam) {
            const updatedParam = { ...pathParam, value: newValue };
            dispatch(updatePathParam({
              pathParam: updatedParam,
              itemUid: item.uid,
              collectionUid: collection.uid
            }));
          }
          return dispatch(saveRequest(item.uid, collection.uid, true))
            .then(resolve)
            .catch(reject);
        }
        default:
          return reject(new Error(`Unknown scope type: ${type}`));
      }
    } catch (error) {
      toast.error(`Failed to update variable: ${error.message}`);
      reject(error);
    }
  });
};

// Clears all three script-driven baselines for a given collection:
//   collection-scope env baseline, collection-scope coll-vars baseline, and the
//   workspace-scope global-env baseline. Call at the start of any request kickoff
//   path so a stale baseline from a previous send can't leak into draft merging.
export const clearScriptVariableBaselines = (collectionUid) => (dispatch) => {
  dispatch(_clearScriptCollectionBaselines({ collectionUid }));
  dispatch(_clearScriptGlobalEnvBaseline());
};

export const persistActiveEnvironment = (collectionUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) return;

  const environment = findEnvironmentInCollection(collection, collection.activeEnvironmentUid);
  if (!environment) return;

  if (collection._scriptEnvBaseline) {
    // Baseline exists — a draft was flushed earlier in this request cycle.
    // Write to disk silently (without dispatching _saveEnvironment) to avoid
    // racing with file-watcher callbacks.
    const envCopy = { ...environment };
    const { ipcRenderer } = window;
    environmentSchema
      .validate(envCopy)
      .then((validatedEnvironment) => ipcRenderer.invoke('renderer:save-environment', collection.pathname, validatedEnvironment))
      .catch((err) => console.error('Failed to persist environment during script execution:', err));
    return;
  }

  dispatch(saveEnvironment(environment.variables, environment.uid, collectionUid))
    .catch((err) => console.error('Failed to persist environment during script execution:', err));
};

export const collectionVariablesUpdateEvent = ({ collectionVariables, collectionUid }) => (dispatch, getState) => {
  if (!collectionVariables || !collectionUid) return;

  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) return;

  const savedVars = get(collection, 'root.request.vars.req', []);
  const draftVars = collection.draft?.root
    ? get(collection, 'draft.root.request.vars.req', null)
    : null;

  let baseline = collection._scriptCollVarBaseline || null;

  if (!baseline && draftVars) {
    baseline = {};
    savedVars.forEach((v) => {
      if (v.enabled) baseline[v.name] = v.value;
    });
    dispatch(setScriptCollVarBaseline({ collectionUid, baseline }));
  }

  let vars = cloneDeep(draftVars || savedVars);

  vars = applyScriptEnvVars(vars, collectionVariables, baseline);

  // Re-infer dataType only for vars the script actually modified; baseline-mode no-op writes
  // must NOT overwrite a user's in-progress draft type change.
  const modifiedKeys = getScriptModifiedKeys(collectionVariables, baseline);
  modifiedKeys.forEach((name) => {
    const existing = vars.find((v) => v.name === name);
    if (!existing) return;
    const inferred = getDataTypeFromValue(collectionVariables[name]);
    if (inferred === 'string') {
      delete existing.dataType;
    } else {
      existing.dataType = inferred;
    }
  });

  dispatch(scriptUpdateCollectionVars({ collectionUid, vars }));

  // Save from root (not draft) so draft headers/auth/scripts are not persisted to disk.
  const fresh = findCollectionByUid(getState().collections.collections, collectionUid);
  if (fresh) {
    const collectionRootToSave = transformCollectionRootToSave({ root: fresh.root });
    const { ipcRenderer } = window;
    ipcRenderer.invoke('renderer:save-collection-root', fresh.pathname, collectionRootToSave, fresh.brunoConfig)
      .catch((err) => console.error('Failed to persist collection variables:', err));
  }
};

export const selectEnvironment = (environmentUid, collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    const activeWorkspace = state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const collectionCopy = cloneDeep(collection);

    const environment = environmentUid ? findEnvironmentInCollection(collectionCopy, environmentUid) : null;

    if (environmentUid && !environment) {
      return reject(new Error('Environment not found'));
    }

    const { ipcRenderer } = window;
    ipcRenderer.invoke('renderer:update-ui-state-snapshot', {
      type: 'COLLECTION_ENVIRONMENT',
      data: {
        collectionPath: collection?.pathname,
        workspacePathname: activeWorkspace?.pathname || null,
        environmentPath: getCollectionEnvironmentPath(collection, environment),
        selectedEnvironment: environment?.name || ''
      }
    });

    dispatch(clearScriptVariableBaselines(collectionUid));

    dispatch(_selectEnvironment({ environmentUid, collectionUid }));
    resolve();
  });
};

export const selectSidebarRange = ({ uid, searchText, renderedUids }) => (dispatch, getState) => {
  const state = getState();
  const { collections, collectionSortOrder, lastClickedSidebarUid } = state.collections;
  const { workspaces, activeWorkspaceUid } = state.workspaces;
  const activeWorkspace = workspaces.find((w) => w.uid === activeWorkspaceUid) || workspaces.find((w) => w.type === 'default');

  const sidebarEntries = buildSidebarEntries({ collections, workspaces, activeWorkspace, collectionSortOrder });
  const visibleUids = renderedUids || getVisibleSidebarUidsInOrder({ sidebarEntries, searchText });

  const clickedIndex = visibleUids.indexOf(uid);
  if (clickedIndex === -1) return;

  const lastClickedIndex = visibleUids.indexOf(lastClickedSidebarUid);
  const anchorIndex = lastClickedIndex === -1 ? clickedIndex : lastClickedIndex;
  const start = Math.min(anchorIndex, clickedIndex);
  const end = Math.max(anchorIndex, clickedIndex);
  dispatch(setSidebarSelection(visibleUids.slice(start, end + 1)));
};

const getActiveCollectionBeforeClose = (state, isClosing) => {
  const activeTab = find(state.tabs?.tabs, (t) => t.uid === state.tabs?.activeTabUid);
  const workspace = activeTab && isClosing(activeTab) && state.workspaces ? selectActiveWorkspace(state) : null;
  if (!workspace) return null;
  return {
    collectionUid: activeTab.collectionUid,
    workspace,
    switcherOrder: [workspace.scratchCollectionUid, ...selectCollectionsWithOpenTabs(state).map((c) => c.uid)]
  };
};

const focusNeighbourOfClosedCollection = (closedCollection) => (dispatch, getState) => {
  if (!closedCollection) return;
  const { collectionUid, workspace, switcherOrder } = closedCollection;
  const tabsOf = (uid) => getState().tabs.tabs.filter((t) => t.collectionUid === uid);
  if (tabsOf(collectionUid).length > 0) return;

  const neighbourUid = getNeighbourCollectionUid(switcherOrder, collectionUid, (uid) => tabsOf(uid).length > 0);
  if (neighbourUid) {
    const neighbourTabs = tabsOf(neighbourUid);
    const isAfterClosed = switcherOrder.indexOf(neighbourUid) > switcherOrder.indexOf(collectionUid);
    dispatch(focusTab({ uid: (isAfterClosed ? neighbourTabs[0] : last(neighbourTabs)).uid }));
  } else if (workspace.scratchCollectionUid && collectionUid !== workspace.scratchCollectionUid) {
    dispatch(addTab(getWorkspaceTab(workspace.scratchCollectionUid, 'workspaceOverview')));
  }
};

export const removeCollection = (collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }
    const { ipcRenderer } = window;

    // Get active workspace to determine which workspace we're removing from
    const { workspaces } = state;
    const activeWorkspace = workspaces.workspaces.find((w) => w.uid === workspaces.activeWorkspaceUid);

    let workspaceId = 'default';
    if (activeWorkspace) {
      if (activeWorkspace.pathname) {
        workspaceId = activeWorkspace.pathname;
      } else {
        workspaceId = activeWorkspace.uid;
      }
    }

    ipcRenderer
      .invoke('renderer:remove-collection', collection.pathname, collectionUid, workspaceId, collection.name)
      .then(() => {
        // Check if the collection still exists in other workspaces
        return ipcRenderer.invoke('renderer:get-collection-workspaces', collection.pathname);
      })
      .then((remainingWorkspaces) => {
        const closedCollection = getActiveCollectionBeforeClose(getState(), (t) => t.collectionUid === collectionUid);
        // Close tabs for this collection
        dispatch(closeAllCollectionTabs({ collectionUid }));
        dispatch(focusNeighbourOfClosedCollection(closedCollection));

        // Remove collection from workspace in Redux state
        if (activeWorkspace) {
          dispatch(removeCollectionFromWorkspace({
            workspaceUid: activeWorkspace.uid,
            collectionLocation: collection.pathname
          }));
        }

        dispatch(ensureActiveTabInCurrentWorkspace());

        // Only remove from Redux if no workspaces remain
        if (!remainingWorkspaces || remainingWorkspaces.length === 0) {
          return waitForNextTick().then(() => {
            dispatch(_removeCollection({
              collectionUid: collectionUid
            }));
          });
        } else {
          // Collection still exists in other workspaces
        }
      })
      .then(resolve)
      .catch(reject);
  });
};

// Move an external collection into the workspace's collections directory
export const moveCollectionToWorkspace = (collectionUid) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const { workspaces } = state;
    const activeWorkspace = workspaces.workspaces.find((w) => w.uid === workspaces.activeWorkspaceUid);

    if (!activeWorkspace || !activeWorkspace.pathname) {
      return reject(new Error('No active workspace found'));
    }

    if (!isPathExternalToBasePath(activeWorkspace.pathname, collection.pathname)) {
      return reject(new Error('Collection is already inside the workspace'));
    }

    const { ipcRenderer } = window;

    ipcRenderer
      .invoke('renderer:move-collection-to-workspace', {
        workspacePath: activeWorkspace.pathname,
        collectionPath: collection.pathname,
        collectionUid,
        collectionName: collection.name
      })
      .then(async (result) => {
        const closedCollection = getActiveCollectionBeforeClose(getState(), (t) => t.collectionUid === collectionUid);
        dispatch(closeAllCollectionTabs({ collectionUid }));
        dispatch(focusNeighbourOfClosedCollection(closedCollection));
        dispatch(removeCollectionFromWorkspace({
          workspaceUid: activeWorkspace.uid,
          collectionLocation: collection.pathname
        }));
        await waitForNextTick();
        dispatch(_removeCollection({ collectionUid }));

        if (result?.newPath) {
          const openResult = await dispatch(openMultipleCollections([result.newPath], { workspacePath: activeWorkspace.pathname }));
          const reopened = (openResult?.opened || []).some(
            (openedPath) => normalizePath(openedPath) === normalizePath(result.newPath)
          );
          if (!reopened) {
            throw new Error('Collection was moved into the workspace but could not be re-opened. Reload the workspace to access it.');
          }
        }
        dispatch(ensureActiveTabInCurrentWorkspace());
      })
      .then(resolve)
      .catch(reject);
  });
};

export const browseDirectory = () => (dispatch, getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    ipcRenderer.invoke('renderer:browse-directory').then(resolve).catch(reject);
  });
};

export const browseDirectories = () => (dispatch, getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    ipcRenderer.invoke('renderer:browse-directories').then(resolve).catch(reject);
  });
};

export const browseFiles = (filters, properties) => (_dispatch, _getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    ipcRenderer.invoke('renderer:browse-files', filters, properties).then(resolve).catch(reject);
  });
};

export const exportCollectionToPostman = (location, fileName, content, overwrite = false) => (_dispatch, _getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    ipcRenderer
      .invoke('renderer:export-collection-postman', location, fileName, content, overwrite)
      .then(resolve)
      .catch(reject);
  });
};

export const saveCollectionSettings = (collectionUid, brunoConfig = null, silent = false) => async (dispatch, getState) => {
  const collection = findCollectionByUid(getState().collections.collections, collectionUid);
  if (!collection) {
    throw new Error('Collection not found');
  }

  const { ipcRenderer } = window;
  const collectionRootToSave = transformCollectionRootToSave(collection);
  const brunoConfigToSave = brunoConfig || collection.draft?.brunoConfig;

  try {
    // In yml both calls rewrite the single opencollection.yml (root + config), unlike bru where they
    // write collection.bru and bruno.json. Pass the same draft-aware data to both and await sequentially.
    await ipcRenderer.invoke(
      'renderer:save-collection-root',
      collection.pathname,
      collectionRootToSave,
      brunoConfigToSave || collection.brunoConfig
    );

    if (brunoConfigToSave) {
      await ipcRenderer.invoke(
        'renderer:update-bruno-config',
        brunoConfigToSave,
        collection.pathname,
        collectionRootToSave
      );
    }

    if (!silent) {
      toast.success('Collection Settings saved successfully');
    }
    dispatch(saveCollectionDraft({ collectionUid }));
  } catch (err) {
    toast.error('Failed to save collection settings!');
    throw err;
  }
};

export const updateBrunoConfig = (brunoConfig, collectionUid) => (dispatch, getState) => {
  const state = getState();

  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:update-bruno-config', brunoConfig, collection.pathname, collection.root)
      .then(resolve)
      .catch(reject);
  });
};

export const ignoreFolder = (itemUid, collectionUid) => (dispatch, getState) => {
  const state = getState();
  const collection = findCollectionByUid(state.collections.collections, collectionUid);

  return new Promise((resolve, reject) => {
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    const item = findItemInCollection(collection, itemUid);
    if (!item) {
      return reject(new Error('Unable to locate item'));
    }

    const { ipcRenderer } = window;
    ipcRenderer
      .invoke('renderer:ignore-folder', collectionUid, collection.pathname, collection.root, collection.brunoConfig || {}, item.pathname)
      .then((updatedBrunoConfig) => {
        dispatch(_brunoConfigUpdateEvent({ collectionUid, brunoConfig: updatedBrunoConfig }));
        dispatch(_deleteItemFromState({ itemUid, collectionUid }));
        resolve();
      })
      .catch(reject);
  });
};

/**
 * Opens a scratch collection and creates it in Redux state.
 * This is a simplified version of openCollectionEvent for scratch collections,
 * without workspace management, toasts, or sidebar toggles.
 *
 * @param {string} uid - The unique identifier for the scratch collection
 * @param {string} pathname - The filesystem path to the scratch collection
 * @param {Object} brunoConfig - The Bruno configuration object for the collection
 * @returns {Promise} Resolves when the collection is created, rejects on error
 */
export const openScratchCollectionEvent = (uid, pathname, brunoConfig) => (dispatch, getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    const state = getState();
    const existingCollection = state.collections.collections.find(
      (c) => normalizePath(c.pathname) === normalizePath(pathname)
    );

    if (existingCollection) {
      resolve();
      return;
    }

    const collection = {
      version: '1',
      uid,
      name: brunoConfig.name,
      pathname,
      items: [],
      runtimeVariables: {},
      brunoConfig
    };

    ipcRenderer
      .invoke('renderer:get-collection-security-config', pathname)
      .then((securityConfig) => {
        collectionSchema
          .validate(collection)
          .then(() => dispatch(_createCollection({ ...collection, securityConfig })))
          .then(resolve)
          .catch(reject);
      })
      .catch(reject);
  });
};

export const openCollectionEvent = (uid, pathname, brunoConfig, options = {}) => (dispatch, getState) => {
  const { ipcRenderer } = window;

  return new Promise((resolve, reject) => {
    const state = getState();
    const activeWorkspace = state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid);
    const workspaceProcessEnvVariables = activeWorkspace?.processEnvVariables || {};

    const existingCollection = state.collections.collections.find(
      (c) => normalizePath(c.pathname) === normalizePath(pathname)
    );

    const isAlreadyInWorkspace = activeWorkspace?.collections?.some(
      (c) => normalizePath(c.path) === normalizePath(pathname)
    );

    if (existingCollection && isAlreadyInWorkspace) {
      if (!options.silent) {
        toast.success('Collection is already opened');
      }
      resolve();
      return;
    }

    if (existingCollection) {
      if (activeWorkspace) {
        const workspaceCollection = {
          name: brunoConfig.name,
          path: pathname
        };

        ipcRenderer
          .invoke('renderer:add-collection-to-workspace', activeWorkspace.pathname, workspaceCollection)
          .then(() => {
            if (!options.silent) {
              toast.success('Collection added to workspace');
            }
          })
          .catch((err) => {
            console.error('Failed to add collection to workspace', err);
            toast.error('Failed to add collection to workspace');
          });
      }

      dispatch(workspaceEnvUpdateEvent({ processEnvVariables: workspaceProcessEnvVariables }));

      const workspacePathname = activeWorkspace?.pathname || null;

      ipcRenderer.invoke('renderer:snapshot:get')
        .then((snapshot) => hydrateSnapshotLookups(snapshot || {}))
        .then((snapshotLookups) => hydrateCollectionTabs(
          existingCollection,
          dispatch,
          restoreCollectionTabs,
          snapshotLookups,
          workspacePathname,
          true
        ))
        .catch(() => null)
        .finally(resolve);
      return;
    }

    const collection = {
      version: '1',
      uid: uid,
      name: brunoConfig.name,
      pathname: pathname,
      items: [],
      runtimeVariables: {},
      workspaceProcessEnvVariables,
      brunoConfig: brunoConfig
    };

    ipcRenderer.invoke('renderer:get-collection-security-config', pathname).then((securityConfig) => {
      collectionSchema
        .validate(collection)
        .then(() => dispatch(_createCollection({ ...collection, securityConfig })))
        .then(() => {
          const currentState = getState();

          const currentWorkspace = currentState.workspaces.workspaces.find(
            (w) => w.uid === currentState.workspaces.activeWorkspaceUid
          );

          if (currentWorkspace) {
            ipcRenderer.invoke('renderer:set-collection-workspace', uid, currentWorkspace.pathname);

            const alreadyInWorkspace = currentWorkspace.collections?.some(
              (c) => normalizePath(c.path) === normalizePath(pathname)
            );

            if (!alreadyInWorkspace) {
              const workspaceCollection = {
                name: brunoConfig.name,
                path: pathname
              };

              ipcRenderer
                .invoke('renderer:add-collection-to-workspace', currentWorkspace.pathname, workspaceCollection)
                .catch((err) => {
                  console.error('Failed to add collection to workspace', err);
                  toast.error('Failed to add collection to workspace');
                });
            }
          }

          resolve();
        })
        .catch(reject);
    });
  });
};

export const createCollection = (collectionName, collectionFolderName, collectionLocation, options = {}) => (dispatch, getState) => {
  const { ipcRenderer } = window;

  if (!options.workspaceId) {
    const { workspaces } = getState();
    const activeWorkspace = workspaces.workspaces.find((w) => w.uid === workspaces.activeWorkspaceUid);

    if (activeWorkspace && activeWorkspace.pathname) {
      options.workspaceId = activeWorkspace.pathname;
    } else {
      options.workspaceId = 'default';
    }
  }

  return new Promise((resolve, reject) => {
    ipcRenderer
      .invoke('renderer:create-collection', collectionName, collectionFolderName, collectionLocation, options)
      .then(resolve)
      .catch(reject);
  });
};
export const cloneCollection = (collectionName, collectionFolderName, collectionLocation, previousPath) => () => {
  const { ipcRenderer } = window;

  return ipcRenderer.invoke(
    'renderer:clone-collection',
    collectionName,
    collectionFolderName,
    collectionLocation,
    previousPath
  );
};
export const openMultipleCollections = (collectionPaths, options = {}) => () => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;

    ipcRenderer.invoke('renderer:open-multiple-collections', collectionPaths, options)
      .then(resolve)
      .catch((err) => {
        reject();
      });
  });
};

export const collectionAddEnvFileEvent = (payload) => (dispatch, getState) => {
  const { data: environment, meta } = payload;

  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, meta.collectionUid);
    const activeWorkspace = state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid);
    const shouldPersistSelectionFromLastAction = collection?.lastAction?.type === 'ADD_ENVIRONMENT'
      && collection?.lastAction?.payload === environment?.name;
    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    environmentSchema
      .validate(environment)
      .then(() => {
        const environmentWithPath = {
          ...environment,
          pathname: meta?.pathname || environment?.pathname
        };

        return environmentWithPath;
      })
      .then((environmentWithPath) =>
        dispatch(
          _collectionAddEnvFileEvent({
            environment: environmentWithPath,
            collectionUid: meta.collectionUid
          })
        )
      )
      .then(() => {
        if (!shouldPersistSelectionFromLastAction) {
          return;
        }

        const { ipcRenderer } = window;
        ipcRenderer.invoke('renderer:update-ui-state-snapshot', {
          type: 'COLLECTION_ENVIRONMENT',
          data: {
            collectionPath: collection?.pathname,
            workspacePathname: activeWorkspace?.pathname || null,
            environmentPath: getCollectionEnvironmentPath(collection, environment, environment?.pathname),
            selectedEnvironment: environment?.name || ''
          }
        });
      })
      .then(resolve)
      .catch(reject);
  });
};

export const importCollection = (collection, collectionLocation, options = {}) => (dispatch, getState) => {
  return new Promise(async (resolve, reject) => {
    const { ipcRenderer } = window;

    try {
      const state = getState();
      const activeWorkspace = state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid);
      const isMultiple = Array.isArray(collection);

      const result = await ipcRenderer.invoke('renderer:import-collection', collection, collectionLocation, {
        format: options.format || DEFAULT_COLLECTION_FORMAT,
        rawOpenAPISpecs: options.rawOpenAPISpecs
      });
      const importedPaths = result.success.items;

      if (importedPaths.length > 0 && activeWorkspace && activeWorkspace.pathname && activeWorkspace.type !== 'default') {
        for (const importedItem of importedPaths) {
          const workspaceCollection = {
            name: importedItem.name,
            path: importedItem.path
          };
          await ipcRenderer.invoke('renderer:add-collection-to-workspace', activeWorkspace.pathname, workspaceCollection);
        }
      }

      resolve(isMultiple ? importedPaths : importedPaths[0]);
    } catch (error) {
      reject(error);
    }
  });
};

export const importCollectionFromZip = (zipFilePath, collectionLocation) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const state = getState();
  const activeWorkspace = state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid);

  const collectionPath = await ipcRenderer.invoke('renderer:import-collection-zip', zipFilePath, collectionLocation);

  if (activeWorkspace && activeWorkspace.pathname && activeWorkspace.type !== 'default') {
    const collectionName = path.basename(collectionPath);
    await ipcRenderer.invoke('renderer:add-collection-to-workspace', activeWorkspace.pathname, {
      name: collectionName,
      path: collectionPath
    });
  }

  return collectionPath;
};

// Two drops can overlap while the first workspace write is still pending.
const pendingCollectionMoves = new Map();

// Match the workspace writer: keep live entries in saved order, then append new entries.
const reconcileCollectionOrder = (current, keys, order) => {
  const originalIndex = new Map(keys.map((key, index) => [key, index]));
  const retained = new Map();
  const added = [];
  let previous = -1;
  for (const entry of current) {
    const index = originalIndex.get(getCollectionPathKey(entry.path));
    if (index === undefined) {
      added.push(entry);
    } else if (index <= previous) {
      // A separate reorder arrived while this write was pending.
      return;
    } else {
      retained.set(index, entry);
      previous = index;
    }
  }
  return order.filter((index) => retained.has(index)).map((index) => retained.get(index)).concat(added);
};

const persistCollectionMove = (workspaceUid, workspaceKey, draggedItem, targetItem, dispatch, getState) => {
  const activeWorkspace = getState().workspaces.workspaces.find((w) => w.uid === workspaceUid);
  if (!activeWorkspace?.pathname || getCollectionPathKey(activeWorkspace.pathname) !== workspaceKey || !activeWorkspace.collections?.length) {
    return Promise.resolve();
  }

  const entries = activeWorkspace.collections;
  const keys = entries.map((entry) => getCollectionPathKey(entry.path));
  const from = keys.indexOf(getCollectionPathKey(draggedItem.pathname));
  const target = keys.indexOf(getCollectionPathKey(targetItem.pathname));
  if (from === -1 || target === -1 || from === target) {
    return Promise.resolve();
  }

  const order = entries.map((_, index) => index);
  order.splice(from, 1);
  order.splice(order.indexOf(target), 0, from);
  const collectionPaths = order.map((index) => entries[index].path);

  return window.ipcRenderer
    .invoke('renderer:reorder-workspace-collections', activeWorkspace.pathname, collectionPaths)
    .then(() => {
      // A multi-selection sends one move at a time. Keep the next move in sync with the saved order.
      const savedWorkspace = getState().workspaces.workspaces.find((w) => w.uid === workspaceUid);
      if (!savedWorkspace?.pathname || getCollectionPathKey(savedWorkspace.pathname) !== workspaceKey) {
        return;
      }
      const reordered = reconcileCollectionOrder(savedWorkspace.collections || [], keys, order);
      if (reordered) {
        dispatch(updateWorkspace({ uid: activeWorkspace.uid, collections: reordered }));
      }
      const collections = getState().collections.collections;
      const dragged = collections.find((item) => item.uid === draggedItem.uid);
      const currentTarget = collections.find((item) => item.uid === targetItem.uid);
      if (dragged && currentTarget) {
        dispatch(moveCollection({ draggedItem: dragged, targetItem: currentTarget }));
      }
    })
    .catch((err) => {
      console.error('Failed to reorder workspace collections', err);
      return Promise.reject(err);
    });
};

/**
 * Updates Redux collection order and persists it to the active workspace's workspace.yml.
 */
export const moveCollectionAndPersist
  = ({ draggedItem, targetItem }) =>
    (dispatch, getState) => {
      const state = getState();
      const activeWorkspace = state.workspaces.workspaces.find(
        (w) => w.uid === state.workspaces.activeWorkspaceUid
      );
      if (!activeWorkspace?.pathname) {
        return Promise.resolve();
      }

      const workspaceKey = getCollectionPathKey(activeWorkspace.pathname);
      const save = () => persistCollectionMove(activeWorkspace.uid, workspaceKey, draggedItem, targetItem, dispatch, getState);
      const previous = pendingCollectionMoves.get(workspaceKey);
      const pending = previous ? previous.then(save, save) : save();
      pendingCollectionMoves.set(workspaceKey, pending);
      return pending.finally(() => {
        if (pendingCollectionMoves.get(workspaceKey) === pending) {
          pendingCollectionMoves.delete(workspaceKey);
        }
      });
    };

export const saveCollectionSecurityConfig = (collectionUid, securityConfig) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    ipcRenderer
      .invoke('renderer:save-collection-security-config', collection?.pathname, securityConfig)
      .then(async () => {
        await dispatch(setCollectionSecurityConfig({ collectionUid, securityConfig }));
        resolve();
      })
      .catch(reject);
  });
};

export const hydrateCollectionWithUiStateSnapshot = (payload) => (dispatch, getState) => {
  const collectionSnapshotData = payload;
  return new Promise((resolve, reject) => {
    const state = getState();
    try {
      if (!collectionSnapshotData) {
        resolve();
        return;
      }
      const { pathname } = collectionSnapshotData;
      const collection = findCollectionByPathname(state.collections.collections, pathname);
      const collectionCopy = cloneDeep(collection);
      const collectionUid = collectionCopy?.uid;

      // update selected environment
      // Precedence:
      //   1. The environment saved in the ui-state-snapshot always wins.
      //   2. The collection's configured default environment (brunoConfig.presets.defaultEnvironment)
      //      is applied ONLY the first time a collection is opened/imported.
      const environment = findCollectionEnvironmentFromSnapshot(collectionCopy, collectionSnapshotData);

      if (environment) {
        dispatch(_selectEnvironment({ environmentUid: environment?.uid, collectionUid }));
      } else if (collectionSnapshotData?.hasSnapshotEntry === false) {
        const defaultEnvironmentName = collectionCopy?.brunoConfig?.presets?.defaultEnvironment;
        if (defaultEnvironmentName && collectionUid) {
          // Apply the default now if its environment file is already loaded; otherwise mark
          // it pending so it's applied as soon as the file arrives (collectionAddEnvFileEvent).
          dispatch(_applyDefaultEnvironment({ collectionUid, defaultEnvironmentName }));
        }
      }

      // todo: add any other redux state that you want to save

      resolve();
    } catch (error) {
      reject(error);
    }
  });
};

export const fetchOauth2Credentials = (payload) => async (dispatch, getState) => {
  const { request, collection, itemUid, folderUid } = payload;
  const state = getState();
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const globalEnvironmentVariables = getGlobalEnvironmentVariables({ globalEnvironments, activeGlobalEnvironmentUid });
  request.globalEnvironmentVariables = globalEnvironmentVariables;
  return new Promise((resolve, reject) => {
    window.ipcRenderer
      .invoke('renderer:fetch-oauth2-credentials', { itemUid, request, collection })
      .then(({ error, credentials, url, collectionUid, credentialsId, debugInfo }) => {
        if (error) {
          dispatch(
            collectionAddOauth2TimelineEntry({
              collectionUid: collection.uid,
              timestamp: Date.now(),
              debugInfo: safeParseJSON(safeStringifyJSON(debugInfo)),
              folderUid: folderUid || null,
              itemUid: !folderUid ? itemUid : null
            })
          );
          reject(new Error(error));
          return;
        }
        dispatch(
          collectionAddOauth2CredentialsByUrl({
            credentials,
            url,
            collectionUid,
            credentialsId,
            debugInfo: safeParseJSON(safeStringifyJSON(debugInfo)),
            folderUid: folderUid || null,
            itemUid: !folderUid ? itemUid : null
          })
        );
        resolve(credentials);
      })
      .catch(reject);
  });
};

export const refreshOauth2Credentials = (payload) => async (dispatch, getState) => {
  const { request, collection, folderUid, itemUid } = payload;
  const state = getState();
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const globalEnvironmentVariables = getGlobalEnvironmentVariables({ globalEnvironments, activeGlobalEnvironmentUid });
  request.globalEnvironmentVariables = globalEnvironmentVariables;
  return new Promise((resolve, reject) => {
    window.ipcRenderer
      .invoke('renderer:refresh-oauth2-credentials', { itemUid, request, collection })
      .then(({ credentials, url, collectionUid, debugInfo, credentialsId }) => {
        dispatch(
          collectionAddOauth2CredentialsByUrl({
            credentials,
            url,
            collectionUid,
            credentialsId,
            debugInfo: safeParseJSON(safeStringifyJSON(debugInfo)),
            folderUid: folderUid || null,
            itemUid: !folderUid ? itemUid : null
          })
        );
        resolve(credentials);
      })
      .catch(reject);
  });
};

export const clearOauth2Cache = (payload) => async (dispatch, getState) => {
  const { collectionUid, url, credentialsId } = payload;
  return new Promise((resolve, reject) => {
    window.ipcRenderer
      .invoke('clear-oauth2-cache', collectionUid, url, credentialsId)
      .then(() => {
        dispatch(
          collectionClearOauth2CredentialsByUrlAndCredentialsId({
            url,
            collectionUid,
            credentialsId
          })
        );
        resolve();
      })
      .catch(reject);
  });
};

export const isOauth2AuthorizationRequestInProgress = () => async () => {
  return new Promise((resolve, reject) => {
    window.ipcRenderer
      .invoke('renderer:is-oauth2-authorization-request-in-progress')
      .then(resolve)
      .catch(reject);
  });
};

export const cancelOauth2AuthorizationRequest = () => async () => {
  return new Promise((resolve, reject) => {
    window.ipcRenderer
      .invoke('renderer:cancel-oauth2-authorization-request')
      .then(resolve)
      .catch(reject);
  });
};

// todo: could be removed
export const loadRequestViaWorker
  = ({ collectionUid, pathname }) =>
    (dispatch, getState) => {
      return new Promise(async (resolve, reject) => {
        const { ipcRenderer } = window;
        ipcRenderer.invoke('renderer:load-request-via-worker', { collectionUid, pathname }).then(resolve).catch(reject);
      });
    };

// todo: could be removed
export const loadRequest
  = ({ collectionUid, pathname }) =>
    (dispatch, getState) => {
      return new Promise(async (resolve, reject) => {
        const { ipcRenderer } = window;
        ipcRenderer.invoke('renderer:load-request', { collectionUid, pathname }).then(resolve).catch(reject);
      });
    };

export const loadLargeRequest
  = ({ collectionUid, pathname }) =>
    (dispatch, getState) => {
      return new Promise(async (resolve, reject) => {
        const { ipcRenderer } = window;
        ipcRenderer.invoke('renderer:load-large-request', { collectionUid, pathname }).then(resolve).catch(reject);
      });
    };

const pendingMounts = new Map();

const waitForCollectionMounted = (collectionUid) => {
  const { ipcRenderer } = window;
  let unsubscribe = () => {};
  const mounted = new Promise((resolve, reject) => {
    unsubscribe = ipcRenderer.on('main:collection-mounted', (payload) => {
      if (payload?.collectionUid !== collectionUid) return;
      unsubscribe();
      if (payload.error) {
        reject(new Error(payload.error));
        return;
      }
      resolve();
    });
  });
  return { mounted, unsubscribe };
};

export const mountCollection
  = ({ collectionUid, collectionPathname, brunoConfig, skipTabRestore = false, workspacePathname = null, prioritizedPathname = null }) =>
    (dispatch, getState) => {
      dispatch(updateCollectionMountStatus({ collectionUid, mountStatus: 'mounting' }));
      const fileCacheEnabled = getState().app?.preferences?.cache?.file?.enabled;
      const channel = fileCacheEnabled ? 'renderer:mount-collection-v2' : 'renderer:mount-collection';
      const { mounted, unsubscribe } = waitForCollectionMounted(collectionUid);
      mounted.catch(() => {});
      const mount = new Promise(async (resolve, reject) => {
        callIpc(channel, { collectionUid, collectionPathname, brunoConfig, workspacePathname, prioritizedPathname })
          .then(async (transientDirPath) => {
            dispatch(updateCollectionMountStatus({ collectionUid, mountStatus: 'mounted' }));
            dispatch(addTransientDirectory({ collectionUid, pathname: transientDirPath }));

            const collection = getState().collections.collections.find((c) => c.uid === collectionUid);
            if (collection?.pathname) {
              if (!skipTabRestore) {
                await hydrateCollectionTabs(collection, dispatch, restoreCollectionTabs, null, workspacePathname);
              }

              const collectionSnapshotState = await window.ipcRenderer
                .invoke('renderer:snapshot:get-collection', collection.pathname, workspacePathname)
                .catch(() => null);
              await dispatch(hydrateCollectionWithUiStateSnapshot(
                collectionSnapshotState
                  ? { pathname: collection.pathname, ...collectionSnapshotState, hasSnapshotEntry: true }
                  : { pathname: collection.pathname, hasSnapshotEntry: false }
              ));
            }
          })
          .then(resolve)
          .catch((err) => {
            dispatch(updateCollectionMountStatus({ collectionUid, mountStatus: 'unmounted' }));
            reject(err);
          });
      });
      pendingMounts.set(collectionUid, { mount, mounted });
      const clearPendingMount = () => {
        if (pendingMounts.get(collectionUid)?.mount === mount) pendingMounts.delete(collectionUid);
      };
      mount.then(clearPendingMount, () => {
        unsubscribe();
        clearPendingMount();
      });
      return mount;
    };

let latestMountActionId = 0;

export const dropPendingMountAction = () => {
  latestMountActionId += 1;
};

export const runWithMountedCollections = (collectionUids, action, mountOptions = {}) => (dispatch, getState) => {
  const actionId = ++latestMountActionId;
  const getCollection = (collectionUid) => findCollectionByUid(getState().collections.collections, collectionUid);
  const isCollectionLoaded = (collection) => collection?.mountStatus === 'mounted' && !collection.isLoading;
  const isCollectionReady = (collection) => isCollectionLoaded(collection) && !pendingMounts.has(collection.uid);

  const mountAndWait = (collectionUid) => {
    const collection = getCollection(collectionUid);
    if (!collection) return Promise.reject(new Error('Collection not found'));
    if (isCollectionReady(collection)) return Promise.resolve();
    if (isCollectionLoaded(collection)) return pendingMounts.get(collectionUid).mount;

    if (collection.mountStatus === 'unmounted') {
      dispatch(mountCollection({
        collectionUid,
        collectionPathname: collection.pathname,
        brunoConfig: collection.brunoConfig,
        ...mountOptions
      }));
    }

    const pendingMount = pendingMounts.get(collectionUid);
    if (pendingMount) return Promise.all([pendingMount.mounted, pendingMount.mount]);
    return waitForCollectionMounted(collectionUid).mounted;
  };

  const collections = collectionUids.map(getCollection);
  if (collections.every(isCollectionReady)) {
    action(collections);
    return Promise.resolve();
  }

  return Promise.all(collectionUids.map(mountAndWait))
    .then(() => true)
    .catch((error) => {
      console.error('Failed to mount collection', error);
      if (actionId === latestMountActionId) toast.error('Failed to mount collection');
      return false;
    })
    .then((allMounted) => {
      if (allMounted && actionId === latestMountActionId) action(collectionUids.map(getCollection));
    });
};

export const dropItemsWithMountedCollections = ({ collectionUid, targetPathname, draggedItems, dropType, canDrop }) => (dispatch) => {
  const collectionUids = [...new Set([collectionUid, ...draggedItems.map((item) => item.sourceCollectionUid)])];

  return dispatch(runWithMountedCollections(collectionUids, (collections) => {
    const findMountedItem = (uid, pathname) => {
      const collection = collections.find((c) => c.uid === uid);
      if (!collection) return null;
      return collection.pathname === pathname ? collection : findItemInCollectionByPathname(collection, pathname);
    };

    const targetItem = findMountedItem(collectionUid, targetPathname);
    if (!targetItem) return;

    const mountedItems = draggedItems
      .map((item) => {
        const mountedItem = findMountedItem(item.sourceCollectionUid, item.pathname);
        return mountedItem && { ...mountedItem, sourceCollectionUid: item.sourceCollectionUid };
      })
      .filter((item) => item && canDrop(item, targetItem));
    if (!mountedItems.length) return;

    dispatch(handleMultipleCollectionItemsDrop({ targetItem, draggedItems: mountedItems, dropType, collectionUid }))
      .catch((error) => console.error('Failed to move items', error));
  }, { skipTabRestore: true }));
};

export const showInFolder = (collectionPath) => () => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    ipcRenderer.invoke('renderer:show-in-folder', collectionPath).then(resolve).catch(reject);
  });
};

export const updateRunnerConfiguration
  = (collectionUid, selectedRequestItems, requestItemsOrder, delay) => (dispatch) => {
    dispatch(
      _updateRunnerConfiguration({
        collectionUid,
        selectedRequestItems,
        requestItemsOrder,
        delay
      })
    );
  };

export const updateActiveConnectionsInStore = (activeConnectionIds) => (dispatch, getState) => {
  dispatch(updateActiveConnections(activeConnectionIds));
};

export const openCollectionSettings
  = (collectionUid, tabName = 'overview', section) =>
    (dispatch, getState) => {
      const state = getState();
      const collection = findCollectionByUid(state.collections.collections, collectionUid);

      return new Promise((resolve, reject) => {
        if (!collection) {
          return reject(new Error('Collection not found'));
        }

        dispatch(updateSettingsSelectedTab({
          collectionUid: collection.uid,
          tab: tabName
        }));

        if (section) {
          dispatch(updateSettingsSection({
            collectionUid: collection.uid,
            section
          }));
        }

        dispatch(addTab({
          uid: collection.uid,
          collectionUid: collection.uid,
          type: 'collection-settings'
        }));

        resolve();
      });
    };

export const saveDotEnvVariables = (collectionUid, variables, filename = '.env') => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    ipcRenderer
      .invoke('renderer:save-dotenv-variables', collection.pathname, variables, filename)
      .then(resolve)
      .catch(reject);
  });
};

export const saveDotEnvRaw = (collectionUid, content, filename = '.env') => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    ipcRenderer
      .invoke('renderer:save-dotenv-raw', collection.pathname, content, filename)
      .then(resolve)
      .catch(reject);
  });
};

export const createDotEnvFile = (collectionUid, filename = '.env') => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    ipcRenderer
      .invoke('renderer:create-dotenv-file', collection.pathname, filename)
      .then(resolve)
      .catch(reject);
  });
};

export const deleteDotEnvFile = (collectionUid, filename = '.env') => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return new Promise((resolve, reject) => {
    const state = getState();
    const collection = findCollectionByUid(state.collections.collections, collectionUid);

    if (!collection) {
      return reject(new Error('Collection not found'));
    }

    ipcRenderer
      .invoke('renderer:delete-dotenv-file', collection.pathname, filename)
      .then(resolve)
      .catch(reject);
  });
};

export const cloneGitRepository = (data) => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:clone-git-repository', data);
};

export const listSshKeys = () => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:list-ssh-keys');
};

export const fetchBranchesForRepositoryUrl = (url) => (dispatch, getState) => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:list-remote-branches-for-url', { url });
};

const UNREADABLE_FOLDER_STATUSES = ['not-found', 'no-access', 'not-a-folder', 'unreadable'];

export const findCollectionsInClonedRepository = (dir) => async () => {
  const result = await callIpc('renderer:collection-search:find-in-folders', {
    requestId: uuid(),
    paths: [dir],
    wholeRepository: true
  });
  const rootStatus = result.folders?.[0]?.status;
  if (UNREADABLE_FOLDER_STATUSES.includes(rootStatus)) {
    throw new Error(`Unable to read cloned repository (${rootStatus})`);
  }
  return {
    items: result.collections
      .map(({ path: pathname, name }) => ({ pathname, name }))
      .sort((a, b) => a.pathname.localeCompare(b.pathname)),
    skippedItems: [...result.brokenCollectionPaths].sort((a, b) => a.localeCompare(b))
  };
};

export const revealItemInSidebar = ({ collectionUid, itemUid, expandTarget = false }) => (dispatch, getState) => {
  const collection = findCollectionByUid(getState().collections.collections, collectionUid);
  if (!collection) {
    return true;
  }

  const item = findItemInCollection(collection, itemUid);
  if (!item) {
    return collection.mountStatus === 'mounted' && !collection.isLoading;
  }

  if (collection.collapsed) {
    dispatch(expandCollection(collection.uid));
  }

  const treePath = getTreePathFromCollectionToItem(collection, item);
  const nodes = expandTarget ? treePath : treePath.slice(0, -1);

  nodes.forEach((node) => {
    if (isCollectionItemCollapsed(node)) {
      dispatch(expandItem({ collectionUid, itemUid: node.uid }));
    }
  });

  return true;
};

export const revealTabInSidebar = (tabUid) => (dispatch, getState) => {
  const tab = getState().tabs.tabs.find((t) => t.uid === tabUid);
  if (!tab?.collectionUid) {
    return true;
  }

  const isExampleTab = tab.type === 'response-example';

  const isRevealSettled = dispatch(revealItemInSidebar({
    collectionUid: tab.collectionUid,
    itemUid: isExampleTab ? tab.itemUid : tab.uid,
    expandTarget: isExampleTab
  }));

  if (isRevealSettled) {
    dispatch(setSidebarRevealRequest({ uid: tabUid, requestedAt: Date.now() }));
  }

  return isRevealSettled;
};

/**
 * If the current active tab belongs to another workspace, focus this workspace's Overview, or show the start page.
 */
export const ensureActiveTabInCurrentWorkspace = () => (dispatch, getState) => {
  const state = getState();
  const result = getTabToFocusForCurrentWorkspace(state);
  if (!result) {
    return; // Already in workspace, or no active workspace.
  }
  if (!result.uid) {
    dispatch(clearActiveTab());
    return;
  }
  dispatch(focusTab({ uid: result.uid }));
};

/**
 * Close tabs and delete any transient request files from the filesystem.
 * This thunk wraps the closeTabs reducer to handle transient file cleanup automatically.
 * Also drops openapi-sync redux state (drift, storedSpec, tabUiState) for any
 * openapi-sync tab that's about to close — collected BEFORE the close so we can
 * still read the closing tabs' collectionUids from state.
 */
export const closeTabs = ({ tabUids, reopenable }) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const state = getState();
  const collections = state.collections.collections;
  const tempDirectories = state.collections.tempDirectories || {};

  // Find transient items and group by temp directory before closing tabs
  const transientByTempDir = {};
  each(tabUids, (tabUid) => {
    for (const collection of collections) {
      const item = findItemInCollection(collection, tabUid);
      if (item?.isTransient && item.pathname) {
        const tempDir = tempDirectories[collection.uid];
        if (tempDir) {
          if (!transientByTempDir[tempDir]) {
            transientByTempDir[tempDir] = [];
          }
          transientByTempDir[tempDir].push(item.pathname);
        }
        break;
      }
    }
  });

  const closedCollection = getActiveCollectionBeforeClose(state, (t) => tabUids.includes(t.uid));

  const closingOpenApiSyncCollectionUids = (state.tabs?.tabs || [])
    .filter((t) => tabUids.includes(t.uid) && t.type === 'openapi-sync' && t.collectionUid)
    .map((t) => t.collectionUid);

  // Close the tabs first
  await dispatch(_closeTabs({ tabUids, reopenable }));

  // Clear persisted scope AFTER unmount — otherwise useTrackScroll's cleanup flush
  // would rewrite scroll position to localStorage right after we cleared it.
  each(tabUids, (tabUid) => clearPersistedScope(tabUid));

  dispatch(focusNeighbourOfClosedCollection(closedCollection));

  // After close, the reducer may have set active tab to one from another workspace. Ensure it belongs to this workspace: its overview if open, else the start page.
  // Dispatch is synchronous; state is already updated by _closeTabs above.
  await dispatch(ensureActiveTabInCurrentWorkspace());

  // Drop openapi-sync per-collection state (drift, storedSpec, tabUiState) for any closed openapi-sync tabs.
  for (const collectionUid of closingOpenApiSyncCollectionUids) {
    dispatch(clearOpenApiSyncTabState({ collectionUid }));
  }

  // Delete transient files after tabs are closed
  for (const [tempDir, filePaths] of Object.entries(transientByTempDir)) {
    try {
      const results = await ipcRenderer.invoke('renderer:delete-transient-requests', filePaths, tempDir);
      if (results.errors?.length > 0) {
        console.error('Errors deleting transient files:', results.errors);
      }
    } catch (err) {
      console.error('Failed to delete transient request files:', err);
    }
  }
};

/**
 * Reopen last closed tab from the tabs slice stack and ensure active tab/workspace consistency.
 */
export const reopenClosedTab = ({ collectionUid } = {}) => async (dispatch) => {
  dispatch(reopenLastClosedTab({ collectionUid }));
  await dispatch(ensureActiveTabInCurrentWorkspace());
};

export const waitForCollectionInStore = (getState, collectionUid, { timeoutMs = 15000, intervalMs = 50 } = {}) => {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const check = () => {
      const collection = findCollectionByUid(getState().collections.collections, collectionUid);
      if (collection) {
        return resolve(collection);
      }
      if (Date.now() - startedAt >= timeoutMs) {
        return reject(new Error('Collection did not reopen after migration'));
      }
      setTimeout(check, intervalMs);
    };
    check();
  });
};

const isYmlMigrationRunning = (state) => {
  const isRunning = (status) => status === 'migrating' || status === 'cancelling';
  return isRunning(state.collectionMigration.status) || isRunning(state.bulkCollectionMigration.status);
};

const convertCollectionToYml = (collectionUid, { onFailure = () => { }, remount = true } = {}) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const state = getState();

  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) {
    throw new Error('Collection not found');
  }
  const collectionPathname = collection.pathname;
  const workspacePathname = selectActiveWorkspace(state)?.pathname || null;

  // The collection re-opens through the normal main:collection-opened flow, but that event
  // arrives before this thunk regains control and openCollectionEvent awaits nested IPC —
  // so poll for the collection to land in the store, then mount it (nothing else mounts a
  // freshly opened collection outside boot hydration and sidebar clicks).
  const remountReopenedCollection = async () => {
    const reopenedCollection = await waitForCollectionInStore(getState, collectionUid);
    if (!remount) {
      return;
    }
    await dispatch(mountCollection({
      collectionUid,
      collectionPathname: reopenedCollection.pathname,
      brunoConfig: reopenedCollection.brunoConfig,
      skipTabRestore: true,
      workspacePathname
    }));
  };

  const closedCollection = getActiveCollectionBeforeClose(getState(), (t) => t.collectionUid === collectionUid);
  dispatch(closeAllCollectionTabs({ collectionUid }));
  dispatch(focusNeighbourOfClosedCollection(closedCollection));
  dispatch(ensureActiveTabInCurrentWorkspace());
  // Flush the snapshot while the collection is still in the store: its entry serializes
  // with the now-empty tab list, replacing any stale .bru tabs on disk for the active
  // workspace. Inactive workspace entries for a shared collection are remapped in main
  // (remapCollectionTabPaths) after the disk convert — force-flush alone cannot touch them.
  await flushSnapshotNow(getState);
  // Drop the collection from the store only — not from the workspace file — so it
  // disappears from the ui during migration and comes back on reopen.
  dispatch(_removeCollection({ collectionUid }));

  let convertedOnDisk = false;
  try {
    const result = await ipcRenderer.invoke('renderer:migrate-collection-to-yml', collectionPathname, collectionUid);
    convertedOnDisk = true;
    if (result?.reopenError) {
      throw new Error(result.reopenError);
    }
    await remountReopenedCollection();
  } catch (err) {
    onFailure(err);
    try {
      await remountReopenedCollection();
      err.reopened = true;
    } catch (_) {
      err.reopened = false;
      toast.error('Collection could not be reopened automatically. Please reopen it manually.');
    }
    err.convertedOnDisk = convertedOnDisk;
    throw err;
  }
};

const isMigrationCancelledError = (err) => /migration cancelled/i.test(err?.message || '');

export const migrateCollectionToYml = (collectionUid) => async (dispatch, getState) => {
  const state = getState();

  if (isYmlMigrationRunning(state)) {
    toast.error('Another conversion is in progress');
    return;
  }

  if (!findCollectionByUid(state.collections.collections, collectionUid)) {
    throw new Error('Collection not found');
  }

  dispatch(migrationStarted());

  try {
    await dispatch(convertCollectionToYml(collectionUid, {
      onFailure: (err) => {
        const wasCancelled = getState().collectionMigration.status === 'cancelling' || isMigrationCancelledError(err);
        if (wasCancelled) {
          toast('Migration cancelled');
        } else {
          toast.error(`Migration failed: ${err?.message || 'Unknown error'}`);
        }
      }
    }));

    // Freshly created collections start collapsed; expand it back like before migration
    const migratedCollection = findCollectionByUid(getState().collections.collections, collectionUid);
    if (migratedCollection?.collapsed) {
      dispatch(toggleCollection(collectionUid));
    }
    dispatch(updateSettingsSelectedTab({ collectionUid, tab: 'overview' }));
    dispatch(addTab({
      uid: collectionUid,
      collectionUid,
      type: 'collection-settings'
    }));
    toast.success('Collection migrated to YML format successfully');
  } finally {
    dispatch(migrationEnded());
  }
};

export const cancelMigrateCollectionToYml = (collectionUid) => (dispatch) => {
  const { ipcRenderer } = window;
  dispatch(migrationCancelRequested());
  return ipcRenderer.invoke('renderer:cancel-migrate-collection-to-yml', collectionUid);
};

const waitForMountToFinish = (getState, collectionUid, shouldStop) => new Promise((resolve) => {
  const check = () => {
    const collection = findCollectionByUid(getState().collections.collections, collectionUid);
    if (!collection) {
      return resolve(null);
    }
    if (collection.mountStatus !== 'mounting' || shouldStop()) {
      return resolve(collection.mountStatus);
    }
    setTimeout(check, 50);
  };
  check();
});

const getBulkMigrationOutcome = (err, { isCancelling }) => {
  if (err?.convertedOnDisk) {
    return { status: 'done', error: err.reopened ? null : 'Converted, but it could not be reopened. Reopen it from the workspace.' };
  }
  if (isCancelling || isMigrationCancelledError(err)) {
    return { status: 'cancelled' };
  }
  if (/already in YML format/i.test(err?.message || '')) {
    return { status: 'done' };
  }
  return { status: 'failed', error: formatIpcError(err) || 'Unknown error' };
};

const toastBulkMigrationSummary = (items) => {
  const countByStatus = (status) => items.filter((item) => item.status === status).length;
  const converted = countByStatus('done');
  const failed = countByStatus('failed');

  if (countByStatus('cancelled') > 0) {
    toast(`Conversion cancelled. ${converted} of ${items.length} ${pluralizeWord('collection', items.length)} converted.`);
  } else if (failed > 0) {
    toast.error(`${failed} of ${items.length} ${pluralizeWord('collection', items.length)} failed to convert`);
  } else {
    toast.success(`Converted ${converted} ${pluralizeWord('collection', converted)} to YML format`);
  }
};

const runBulkMigrationQueue = (collectionUids) => async (dispatch, getState) => {
  const isCancelling = () => getState().bulkCollectionMigration.status === 'cancelling';

  for (const collectionUid of collectionUids) {
    if (isCancelling()) {
      break;
    }

    dispatch(bulkMigrationItemStarted({ collectionUid }));

    try {
      const collection = findCollectionByUid(getState().collections.collections, collectionUid);
      if (!collection) {
        throw new Error('Collection is no longer open');
      }
      if (collection.format !== 'bru') {
        dispatch(bulkMigrationItemEnded({ collectionUid, status: 'done' }));
        continue;
      }

      const wasCollapsed = collection.collapsed;
      const mountStatus = await waitForMountToFinish(getState, collectionUid, isCancelling);

      if (isCancelling()) {
        dispatch(bulkMigrationItemEnded({ collectionUid, status: 'cancelled' }));
        break;
      }
      if (mountStatus === null) {
        throw new Error('Collection is no longer open');
      }

      // Only collections that were mounted need to be opened
      await dispatch(convertCollectionToYml(collectionUid, { remount: mountStatus === 'mounted' }));

      // Freshly created collections start collapsed, expand it back if it was expanded before migration
      const migratedCollection = findCollectionByUid(getState().collections.collections, collectionUid);
      if (!wasCollapsed && migratedCollection?.collapsed) {
        dispatch(toggleCollection(collectionUid));
      }

      dispatch(bulkMigrationItemEnded({ collectionUid, status: 'done' }));
    } catch (err) {
      dispatch(bulkMigrationItemEnded({ collectionUid, ...getBulkMigrationOutcome(err, { isCancelling: isCancelling() }) }));
    }
  }

  dispatch(bulkMigrationEnded());
  toastBulkMigrationSummary(getState().bulkCollectionMigration.items);
};

export const migrateCollectionsToYml = (collectionUids) => async (dispatch, getState) => {
  const state = getState();

  if (isYmlMigrationRunning(state)) {
    return;
  }

  const collections = collectionUids
    .map((collectionUid) => findCollectionByUid(state.collections.collections, collectionUid))
    .filter(Boolean);

  dispatch(bulkMigrationStarted({
    collections: collections.map((collection) => ({
      collectionUid: collection.uid,
      collectionPathname: collection.pathname,
      collectionName: collection.name
    }))
  }));

  await dispatch(runBulkMigrationQueue(collections.map((collection) => collection.uid)));
};

export const retryFailedBulkMigrations = () => async (dispatch, getState) => {
  const state = getState();

  if (isYmlMigrationRunning(state)) {
    return;
  }

  const collectionUids = state.bulkCollectionMigration.items
    .filter((item) => item.status === 'failed')
    .map((item) => item.collectionUid);

  dispatch(bulkMigrationRetryStarted({ collectionUids }));
  await dispatch(runBulkMigrationQueue(collectionUids));
};

export const cancelBulkMigrateCollectionsToYml = () => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  dispatch(bulkMigrationCancelRequested());

  const inProgress = getState().bulkCollectionMigration.items.find((item) => item.status === 'migrating');
  if (!inProgress) {
    return;
  }
  return ipcRenderer.invoke('renderer:cancel-migrate-collection-to-yml', inProgress.collectionUid);
};
