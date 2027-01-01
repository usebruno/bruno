import toast from 'react-hot-toast';
import get from 'lodash/get';
import { generateUidBasedOnHash } from '@usebruno/common/utils';
import { uuid } from 'utils/common';
import { formatIpcError } from 'utils/common/error';
import { callIpc } from 'utils/common/ipc';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import { selectCollections } from 'src/selectors/collections';
import { updatePreferences } from 'providers/ReduxStore/slices/app';
import { browseDirectories, browseDirectory, mountCollection, openMultipleCollections, waitForCollectionInStore } from 'providers/ReduxStore/slices/collections/actions';
import { expandCollection } from 'providers/ReduxStore/slices/collections';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { openWorkspaceAtPath } from 'providers/ReduxStore/slices/workspaces/actions';
import {
  showOpenCollectionModal,
  homePathLoaded,
  showOpenCollectionPage,
  hideOpenCollectionModal,
  folderPickStarted,
  folderSearchStarted,
  folderSearchFinished,
  folderPickEnded,
  folderResultAddedToSearch,
  folderResultCleared,
  importLoadStarted,
  importLoadEnded,
  importRequested,
  collectionsOpeningStarted,
  collectionsOpeningEnded,
  recentsLoadStarted,
  recentsLoadFinished,
  recentsLoadFailed,
  myComputerScanStarted,
  myComputerLocationsReceived,
  myComputerStoredCollectionsLoaded,
  myComputerScanFailed,
  myComputerCollectionsGone
} from './index';
import { selectOpenCollectionPathKeys } from './selectors';
import { countOf, getFolderSearchOutcome } from './folder-results';
import { getFolderName, toPathKey } from './collection-paths';
import { readImportableFiles, readImportFiles, readImportText } from 'utils/importers/import-sources';

const getSearchLabel = (folderPaths) =>
  folderPaths.length === 1 ? getFolderName(folderPaths[0]) : `${folderPaths.length} folders`;

const cancelSearchInMain = (searchId) => callIpc('renderer:collection-search:cancel', { requestId: searchId });

const cancelScanInMain = (scanId) => callIpc('renderer:collection-scan:cancel', { scanId });

export const closeOpenCollectionModal = () => (dispatch, getState) => {
  const { openingId, chooseFolder, myComputer } = getState().openCollectionModal;
  if (openingId) {
    return;
  }
  if (chooseFolder.searchId) {
    cancelSearchInMain(chooseFolder.searchId);
  }
  if (myComputer.status === 'scanning') {
    cancelScanInMain(myComputer.scanId);
  }
  dispatch(hideOpenCollectionModal());
};

const findCollectionByPathKey = (state, pathKey) =>
  selectCollections(state).find((collection) => toPathKey(collection.pathname) === pathKey);

const expandCollectionAndOpenSettings = (collection) => (dispatch) => {
  if (collection.mountStatus !== 'mounted' && collection.mountStatus !== 'mounting') {
    dispatch(mountCollection({
      collectionUid: collection.uid,
      collectionPathname: collection.pathname,
      brunoConfig: collection.brunoConfig
    }));
  }
  dispatch(expandCollection(collection.uid));
  dispatch(addTab({ uid: collection.uid, collectionUid: collection.uid, type: 'collection-settings' }));
};

const waitForFirstOpenCollection = async (getState, collectionPaths, alreadyOpenPathKeys, openedPaths) => {
  const openedPathByKey = new Map(openedPaths.map((openedPath) => [toPathKey(openedPath), openedPath]));
  const firstPathKey = collectionPaths
    .map((collectionPath) => toPathKey(collectionPath))
    .find((pathKey) => alreadyOpenPathKeys.has(pathKey) || openedPathByKey.has(pathKey));

  if (alreadyOpenPathKeys.has(firstPathKey)) {
    return findCollectionByPathKey(getState(), firstPathKey);
  }
  if (openedPathByKey.has(firstPathKey)) {
    return waitForCollectionInStore(getState, generateUidBasedOnHash(openedPathByKey.get(firstPathKey))).catch(() => null);
  }
  return null;
};

const describeOpenFailures = (failures) => {
  if (failures.length > 1) {
    return `Failed to open ${countOf(failures.length, 'collection')}`;
  }
  const [{ path: collectionPath, error }] = failures;
  return `Failed to open ${getFolderName(collectionPath)}. ${error.split('\n')[0]}`;
};

// Opens the collections that are not open in the workspace yet, then expands the first selected one and shows its settings.
export const openCollectionsFromModal = (collectionPaths) => async (dispatch, getState) => {
  if (getState().openCollectionModal.openingId) {
    return;
  }
  const openPathKeys = new Set(selectOpenCollectionPathKeys(getState()));
  const alreadyOpenPaths = collectionPaths.filter((collectionPath) => openPathKeys.has(toPathKey(collectionPath)));
  const closedPaths = collectionPaths.filter((collectionPath) => !openPathKeys.has(toPathKey(collectionPath)));

  let openedPaths = [];
  if (closedPaths.length > 0) {
    const openingId = uuid();
    dispatch(collectionsOpeningStarted(openingId));

    let result;
    try {
      result = await dispatch(openMultipleCollections(closedPaths, { silent: true, dontSendDisplayErrors: true, recordRecent: true }));
    } catch (error) {
      dispatch(collectionsOpeningEnded(openingId));
      toast.error('An error occurred while opening the collections');
      return;
    }

    const failures = [
      ...result.failed,
      ...result.invalid.map((collectionPath) => ({ path: collectionPath, error: 'The folder doesn’t exist anymore.' }))
    ];
    if (result.opened.length > 0) {
      toast.success(result.opened.length === 1 ? 'Collection added to workspace' : 'Collections added to workspace');
    }
    if (failures.length > 0) {
      toast.error(describeOpenFailures(failures));
    }
    if (result.invalid.length > 0) {
      dispatch(myComputerCollectionsGone(result.invalid));
    }

    dispatch(collectionsOpeningEnded(openingId));
    openedPaths = result.opened;
  }

  if (openedPaths.length === 0 && alreadyOpenPaths.length === 0) {
    return;
  }
  dispatch(closeOpenCollectionModal());
  const firstCollection = await waitForFirstOpenCollection(getState, collectionPaths, openPathKeys, openedPaths);
  if (firstCollection) {
    dispatch(expandCollectionAndOpenSettings(firstCollection));
  }
};

export const openWorkspaceFromModal = (workspacePath) => async (dispatch, getState) => {
  if (getState().openCollectionModal.openingId) {
    return;
  }
  const openingId = uuid();
  dispatch(collectionsOpeningStarted(openingId));

  try {
    await dispatch(openWorkspaceAtPath(workspacePath));
  } catch (error) {
    dispatch(collectionsOpeningEnded(openingId));
    toast.error(formatIpcError(error) || 'Could not open the workspace');
    return;
  }

  dispatch(collectionsOpeningEnded(openingId));
  dispatch(closeOpenCollectionModal());
};

export const findCollectionsInFolders = (folderPaths, droppedFileCount = 0) => async (dispatch, getState) => {
  const { searchId: runningSearchId } = getState().openCollectionModal.chooseFolder;
  if (runningSearchId) {
    cancelSearchInMain(runningSearchId);
  }

  const searchId = uuid();
  dispatch(folderSearchStarted({ searchId, searchLabel: getSearchLabel(folderPaths) }));
  const isCurrentSearch = () => getState().openCollectionModal.chooseFolder.searchId === searchId;

  let searchResult;
  try {
    searchResult = await callIpc('renderer:collection-search:find-in-folders', { requestId: searchId, paths: folderPaths });
  } catch (error) {
    if (isCurrentSearch()) {
      dispatch(folderPickEnded());
      toast.error('Could not inspect that folder');
    }
    return;
  }
  if (!isCurrentSearch()) {
    return;
  }

  const outcome = getFolderSearchOutcome(searchResult, new Set(selectOpenCollectionPathKeys(getState())), droppedFileCount);
  if (outcome.type === 'list' || outcome.type === 'message') {
    dispatch(folderSearchFinished({ searchId, result: { id: searchId, ...outcome } }));
    return;
  }

  dispatch(folderPickEnded());
  dispatch(folderResultCleared());
  if (outcome.skippedText) {
    toast(outcome.skippedText);
  }
  if (outcome.type === 'open') {
    await dispatch(openCollectionsFromModal(outcome.paths));
  } else if (outcome.type === 'switch') {
    toast.success(`${outcome.name} is already open`);
    await dispatch(openCollectionsFromModal([outcome.path]));
  } else if (outcome.type === 'import') {
    dispatch(showOpenCollectionPage(OPEN_COLLECTION_PAGE.IMPORT));
    dispatch(importRequested({ files: outcome.files }));
  } else {
    toast.success('Those collections are already open');
    await dispatch(openCollectionsFromModal(outcome.paths));
  }
};

export const cancelCollectionSearch = () => (dispatch, getState) => {
  cancelSearchInMain(getState().openCollectionModal.chooseFolder.searchId);
  dispatch(folderPickEnded());
};

const loadImportData = (read) => async (dispatch, getState) => {
  if (getState().openCollectionModal.chooseFolder.searchId) {
    dispatch(cancelCollectionSearch());
  }
  const loadId = uuid();
  dispatch(importLoadStarted(loadId));
  const isCurrentLoad = () => getState().openCollectionModal.importLoadId === loadId;

  try {
    const importData = await read();
    if (isCurrentLoad()) {
      dispatch(importLoadEnded());
      const skippedFileNames = importData.skippedFileNames ?? [];
      if (skippedFileNames.length > 0) {
        toast(`${skippedFileNames.join(', ')} ${skippedFileNames.length === 1 ? 'isn’t a valid collection, so it was' : 'aren’t valid collections, so they were'} skipped.`);
      }
      return importData;
    }
  } catch (error) {
    if (isCurrentLoad()) {
      dispatch(importLoadEnded());
      toast.error(formatIpcError(error) || 'Import collection failed');
    }
  }
  return null;
};

export const loadImportFiles = (files) => loadImportData(() => readImportFiles(files));

export const loadImportText = (text) => loadImportData(() => readImportText(text));

export const loadImportableFiles = (files) => (dispatch) => {
  dispatch(showOpenCollectionPage(OPEN_COLLECTION_PAGE.IMPORT));
  return dispatch(loadImportData(() => readImportableFiles(files)));
};

export const openDroppedItems = ({ folderPaths, hasFolders, files }) => async (dispatch, getState) => {
  if (getState().openCollectionModal.openingId) {
    return;
  }
  if (hasFolders && folderPaths.length === 0) {
    toast.error('Could not read the dropped folders');
    return;
  }
  if (folderPaths.length > 0) {
    dispatch(showOpenCollectionPage(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER));
    await dispatch(findCollectionsInFolders(folderPaths, files.length));
  } else if (files.length > 0) {
    dispatch(showOpenCollectionPage(OPEN_COLLECTION_PAGE.IMPORT));
    return dispatch(loadImportFiles(files));
  }
};

export const pickCollectionFolders = () => async (dispatch, getState) => {
  const { openingId, chooseFolder } = getState().openCollectionModal;
  if (openingId || chooseFolder.status !== 'idle') {
    return;
  }
  dispatch(folderPickStarted());

  let folderPaths;
  try {
    folderPaths = await dispatch(browseDirectories());
  } catch (error) {
    dispatch(folderPickEnded());
    toast.error('An error occurred while opening the folder picker');
    return;
  }

  if (getState().openCollectionModal.chooseFolder.status !== 'picking') {
    return;
  }
  if (folderPaths.length === 0) {
    dispatch(folderPickEnded());
    return;
  }
  await dispatch(findCollectionsInFolders(folderPaths));
};

export const loadRecentCollections = () => async (dispatch) => {
  const loadId = uuid();
  dispatch(recentsLoadStarted(loadId));

  try {
    const items = await callIpc('renderer:recent-collections:remove-deleted-and-list');
    dispatch(recentsLoadFinished({ loadId, items }));
  } catch (error) {
    dispatch(recentsLoadFailed({ loadId, error: formatIpcError(error) }));
  }
};

export const scanMyComputer = () => async (dispatch, getState) => {
  const scanId = uuid();
  const isFirstScan = getState().openCollectionModal.myComputer.status === 'idle';
  dispatch(myComputerScanStarted(scanId));

  try {
    const started = await callIpc('renderer:collection-scan:start', { scanId, includeStoredCollections: isFirstScan });
    if (started) {
      dispatch(myComputerLocationsReceived({ scanId, locations: started.locations }));
      if (started.storedCollections) {
        dispatch(myComputerStoredCollectionsLoaded({ scanId, collections: started.storedCollections }));
      }
    }
  } catch (error) {
    dispatch(myComputerScanFailed({ scanId, error: formatIpcError(error) || 'Could not start the scan' }));
  }
};

const getSearchFolders = (state) => {
  const searchFolders = get(state.app.preferences, 'openCollection.searchFolders');
  return Array.isArray(searchFolders) ? searchFolders : [];
};

const latestSearchSettingSaveIds = {};

const saveSearchSetting = (key, value, channel, failureText) => async (dispatch, getState) => {
  const saveId = uuid();
  latestSearchSettingSaveIds[key] = saveId;
  const { preferences } = getState().app;
  const previousValue = preferences.openCollection?.[key];
  dispatch(updatePreferences({ ...preferences, openCollection: { ...preferences.openCollection, [key]: value } }));

  try {
    await callIpc(channel, value);
  } catch (error) {
    const current = getState().app.preferences;
    if (latestSearchSettingSaveIds[key] === saveId && current.openCollection?.[key] === value) {
      dispatch(updatePreferences({ ...current, openCollection: { ...current.openCollection, [key]: previousValue } }));
    }
    toast.error(formatIpcError(error) || failureText);
    return false;
  }

  if (getState().openCollectionModal.myComputer.status !== 'idle') {
    dispatch(scanMyComputer());
  }
  return true;
};

export const saveSearchWholeComputer = (enabled) =>
  saveSearchSetting('searchWholeComputer', enabled, 'renderer:save-search-whole-computer', 'Could not update whole computer search');

export const addSearchFolders = (folderPaths) => async (dispatch, getState) => {
  const searchFolders = getSearchFolders(getState());
  const savedKeys = new Set(searchFolders.map(toPathKey));
  const newFolders = folderPaths.filter((folderPath) => !savedKeys.has(toPathKey(folderPath)));
  if (newFolders.length === 0) {
    return true;
  }
  return dispatch(saveSearchSetting('searchFolders', [...searchFolders, ...newFolders], 'renderer:save-search-folders', 'Could not add that folder'));
};

export const removeSearchFolder = (folderPath) => async (dispatch, getState) => {
  const searchFolders = getSearchFolders(getState());
  const removedKey = toPathKey(folderPath);
  const remainingFolders = searchFolders.filter((searchFolder) => toPathKey(searchFolder) !== removedKey);
  if (remainingFolders.length === searchFolders.length) {
    return true;
  }
  return dispatch(saveSearchSetting('searchFolders', remainingFolders, 'renderer:save-search-folders', 'Could not remove that folder'));
};

export const pickSearchFolder = () => async (dispatch) => {
  let folderPath;
  try {
    folderPath = await dispatch(browseDirectory());
  } catch (error) {
    toast.error(formatIpcError(error) || 'Could not add that folder');
    return;
  }
  if (folderPath) {
    await dispatch(addSearchFolders([folderPath]));
  }
};

export const addFolderResultToSearch = () => async (dispatch, getState) => {
  const { result } = getState().openCollectionModal.chooseFolder;
  if (await dispatch(addSearchFolders(result.folders))) {
    const text = `Bruno now also searches ${result.folders.map(getFolderName).join(', ')}. Its collections show up in My computer tab too.`;
    dispatch(folderResultAddedToSearch({ resultId: result.id, text }));
  }
};

const loadHomePath = () => async (dispatch) => {
  try {
    const homePath = await callIpc('renderer:get-home-path');
    if (homePath) {
      dispatch(homePathLoaded(homePath));
    }
  } catch (error) {}
};

export const openCollectionModal = (page, { pickFolders = false } = {}) => (dispatch, getState) => {
  const { isOpen, chooseFolder, myComputer, homePath } = getState().openCollectionModal;
  const isFirstMyComputerVisit = page === OPEN_COLLECTION_PAGE.MY_COMPUTER && myComputer.status === 'idle';
  if (page !== OPEN_COLLECTION_PAGE.CHOOSE_FOLDER && chooseFolder.searchId) {
    dispatch(cancelCollectionSearch());
  }
  dispatch(isOpen ? showOpenCollectionPage(page) : showOpenCollectionModal(page));
  if (!homePath) {
    dispatch(loadHomePath());
  }
  if (!isOpen || page === OPEN_COLLECTION_PAGE.RECENTS) {
    dispatch(loadRecentCollections());
  }
  if (isFirstMyComputerVisit) {
    dispatch(scanMyComputer());
  }
  if (pickFolders && page === OPEN_COLLECTION_PAGE.CHOOSE_FOLDER) {
    dispatch(pickCollectionFolders());
  }
};

export const openCollectionModalOnLastPage = () => (dispatch, getState) => {
  const { isOpen, lastPage } = getState().openCollectionModal;
  if (!isOpen) {
    dispatch(openCollectionModal(lastPage));
  }
};

export const recentCollectionsChangedEvent = () => (dispatch, getState) => {
  if (getState().openCollectionModal.isOpen) {
    dispatch(loadRecentCollections());
  }
};
