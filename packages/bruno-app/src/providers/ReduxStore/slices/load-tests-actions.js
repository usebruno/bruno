import cloneDeep from 'lodash/cloneDeep';
import { resolveEnvironmentInheritance } from '@usebruno/common/utils';
import { findCollectionByUid, findEnvironmentInCollection, getGlobalEnvironmentVariables } from 'utils/collections/index';
import { uuid } from 'utils/common';
import {
  loadTestStarting,
  loadTestAccepted,
  loadTestStopping,
  loadTestFailed,
  loadTestEstimateStarted,
  loadTestEstimateFinished,
  loadTestEstimateFailed
} from './load-tests';

// Collection snapshot, environment and runtime variables a load test or capacity estimate runs with.
const buildLoadTestPayload = (state, collectionUid) => {
  const { globalEnvironments, activeGlobalEnvironmentUid } = state.globalEnvironments;
  const collection = findCollectionByUid(state.collections.collections, collectionUid);
  if (!collection) {
    throw new Error('Collection not found');
  }

  const collectionCopy = cloneDeep(collection);
  collectionCopy.globalEnvironmentVariables = getGlobalEnvironmentVariables({ globalEnvironments, activeGlobalEnvironmentUid });
  const environment = resolveEnvironmentInheritance({
    environments: collectionCopy.environments,
    targetEnvironment: findEnvironmentInCollection(collectionCopy, collectionCopy.activeEnvironmentUid)
  });
  return { collection: collectionCopy, environment, runtimeVariables: collectionCopy.runtimeVariables };
};

export const estimateLoadTestCapacity = ({ collectionUid, folderUid, itemUids, config, key }) => (dispatch, getState) => {
  let payload;
  try {
    payload = buildLoadTestPayload(getState(), collectionUid);
  } catch (error) {
    return Promise.reject(error);
  }

  dispatch(loadTestEstimateStarted({ collectionUid, key }));
  const { ipcRenderer } = window;
  return ipcRenderer
    .invoke('renderer:load-test-estimate', { ...payload, folderUid, itemUids, config })
    .then((result) => {
      dispatch(loadTestEstimateFinished({ collectionUid, result }));
      return result;
    })
    .catch((error) => {
      dispatch(loadTestEstimateFailed({ collectionUid, message: error?.message || 'Could not estimate capacity' }));
      throw error;
    });
};

export const startLoadTest = ({ collectionUid, folderUid, itemUids, config }) => (dispatch, getState) => {
  let payload;
  try {
    payload = buildLoadTestPayload(getState(), collectionUid);
  } catch (error) {
    return Promise.reject(error);
  }

  // The run uid is registered before invoking so no early progress event is lost.
  const runUid = uuid();
  dispatch(loadTestStarting({ collectionUid, runUid }));
  const { ipcRenderer } = window;
  return ipcRenderer
    .invoke('renderer:load-test-start', { runUid, ...payload, folderUid, itemUids, config })
    .then((runInfo) => {
      dispatch(loadTestAccepted({ runUid, runInfo }));
      return { runUid, ...runInfo };
    })
    .catch((error) => {
      dispatch(loadTestFailed({ runUid, message: error?.message || 'Could not start the load test' }));
      throw error;
    });
};

export const exportLoadTestReport = ({ extension, fileName, content }) => () => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:load-test-export', { extension, fileName, content });
};

export const stopLoadTest = (runUid) => (dispatch) => {
  dispatch(loadTestStopping({ runUid }));
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:load-test-stop', runUid);
};
