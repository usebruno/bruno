const path = require('node:path');
const { SEARCH_LOCATION_KINDS } = require('@usebruno/common');
const { toPathKey, toResolvedPathKey, isAbsolutePath, isSameOrInside } = require('../../utils/path-keys');

const FOLDER_CHECKED_KINDS = new Set([SEARCH_LOCATION_KINDS.DEFAULT_LOCATION, SEARCH_LOCATION_KINDS.DOCUMENTS, SEARCH_LOCATION_KINDS.WORKSPACE]);

const isUncPath = (folderPath, platform) => platform === 'win32' && folderPath.startsWith('\\\\');

const isComputerLocation = (location) => location.kind === SEARCH_LOCATION_KINDS.COMPUTER;

const buildScanLocations = async ({ preferences, documentsPath, defaultWorkspacePath, lastOpenedWorkspacePaths, homePath, systemRoot, isFolder }) => {
  const { searchFolders, searchWholeComputer } = preferences.openCollection;
  const candidates = [
    { kind: SEARCH_LOCATION_KINDS.DEFAULT_LOCATION, path: preferences.general.defaultLocation },
    { kind: SEARCH_LOCATION_KINDS.DOCUMENTS, path: path.join(documentsPath, 'bruno') },
    ...[defaultWorkspacePath, ...lastOpenedWorkspacePaths].map((workspacePath) => ({ kind: SEARCH_LOCATION_KINDS.WORKSPACE, path: workspacePath })),
    ...searchFolders.map((folderPath) => ({ kind: SEARCH_LOCATION_KINDS.USER, path: folderPath })),
    ...(searchWholeComputer ? [{ kind: SEARCH_LOCATION_KINDS.HOME, path: homePath }] : [])
  ].filter((candidate) => isAbsolutePath(candidate.path));

  const isKept = await Promise.all(candidates.map((candidate) => !FOLDER_CHECKED_KINDS.has(candidate.kind) || isFolder(candidate.path)));

  const locations = new Map();
  candidates
    .filter((_candidate, index) => isKept[index])
    .forEach((candidate) => {
      const resolvedPath = path.resolve(candidate.path);
      const id = toPathKey(resolvedPath);
      const existing = locations.get(id);
      if (existing && (candidate.kind !== SEARCH_LOCATION_KINDS.USER || existing.kind === SEARCH_LOCATION_KINDS.USER)) {
        return;
      }
      locations.delete(id);
      locations.set(id, { id, path: resolvedPath, kind: candidate.kind });
    });
  const computer = searchWholeComputer ? [{ id: 'computer', path: systemRoot, kind: SEARCH_LOCATION_KINDS.COMPUTER }] : [];
  return [...locations.values(), ...computer];
};

const filterCollectionsInSearch = (collections, locations) => {
  if (locations.some(isComputerLocation)) {
    return collections;
  }
  const locationKeys = locations.map((location) => toResolvedPathKey(location.path));
  return collections.filter((collection) => {
    const collectionKey = toResolvedPathKey(collection.path);
    return locationKeys.some((locationKey) => isSameOrInside(locationKey, collectionKey));
  });
};

module.exports = {
  buildScanLocations,
  filterCollectionsInSearch,
  isComputerLocation,
  isUncPath
};
