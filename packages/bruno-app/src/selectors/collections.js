import { createSelector } from '@reduxjs/toolkit';
import {
  countInvalidItems,
  findCollectionByUid,
  getGlobalEnvironmentVariables,
  getGlobalEnvironmentVariablesMasked,
  getWorkspaceCollections
} from 'utils/collections/index';

/**
 * Selectors for accessing collection state without unnecessary re-renders.
 *
 * The collections array gets a new reference whenever a collection or request
 * changes. Components subscribing to the entire array will re-render even
 * when the change is unrelated to them.
 *
 * Prefer:
 * - Selecting only the field or object a component needs.
 * - Using createSelector for derived data and selector factories when each
 *   component needs its own memoization cache.
 * - Reading from useStore().getState() for data needed only in event handlers,
 *   rather than subscribing to changes.
 */

// Use only when the component needs the entire collections array.
export const selectCollections = (state) => state.collections.collections;

export const selectCollectionByUid = (state, collectionUid) =>
  collectionUid ? findCollectionByUid(state.collections.collections, collectionUid) : undefined;

const selectCollectionItemsByUid = (state, collectionUid) =>
  selectCollectionByUid(state, collectionUid)?.items;

const isPathInsideFolder = (pathname, folderPathname) =>
  pathname.startsWith(`${folderPathname}/`) || pathname.startsWith(`${folderPathname}\\`);

/**
 * Git status of a sidebar row: the file's own status, or for a folder a roll-up of everything under it
 * (one shared status, otherwise 'modified'; a conflict anywhere wins). Null when unchanged or not in git.
 */
export const selectItemGitStatus = (state, collectionUid, pathname, isFolder) => {
  const gitStatus = selectCollectionByUid(state, collectionUid)?.gitStatus;
  if (!gitStatus || !pathname) return null;
  if (!isFolder) return gitStatus[pathname] ?? null;

  const statuses = new Set();
  for (const [changedPathname, status] of Object.entries(gitStatus)) {
    if (isPathInsideFolder(changedPathname, pathname)) statuses.add(status);
  }
  if (statuses.size === 0) return null;
  if (statuses.has('conflicted')) return 'conflicted';
  return statuses.size === 1 ? [...statuses][0] : 'modified';
};

export const selectCollectionSortOrder = (state) => state.collections.collectionSortOrder;

export const selectSelectedSidebarUids = (state) => state.collections.selectedSidebarUids;

export const selectActiveWorkspace = (state) => {
  const { workspaces, activeWorkspaceUid } = state.workspaces;
  return workspaces?.find((w) => w.uid === activeWorkspaceUid);
};

export const selectCollectionsWithOpenTabs = createSelector(
  [selectCollections, (state) => state.workspaces.workspaces, selectActiveWorkspace, (state) => state.tabs.tabs],
  (collections, workspaces, activeWorkspace, tabs) => {
    const collectionsByUid = new Map(getWorkspaceCollections({ collections, workspaces, activeWorkspace })
      .filter((c) => c.mountStatus === 'mounted')
      .map((c) => [c.uid, c]));

    return [...new Set(tabs.map((t) => t.collectionUid))]
      .filter((uid) => collectionsByUid.has(uid))
      .map((uid) => ({ uid, name: collectionsByUid.get(uid).name }));
  }
);

const selectGlobalEnvironments = (state) => state.globalEnvironments.globalEnvironments;
const selectActiveGlobalEnvironmentUid = (state) => state.globalEnvironments.activeGlobalEnvironmentUid;

// Each component gets its own memoized selector to avoid recreating the
// combined collection object when its inputs haven't changed.
export const makeSelectCollectionWithGlobals = () =>
  createSelector(
    [selectCollectionByUid, selectGlobalEnvironments, selectActiveGlobalEnvironmentUid],
    (collection, globalEnvironments, activeGlobalEnvironmentUid) => {
      if (!collection) {
        return collection;
      }

      return {
        ...collection,
        globalEnvironmentVariables: getGlobalEnvironmentVariables({ globalEnvironments, activeGlobalEnvironmentUid }),
        globalEnvSecrets: getGlobalEnvironmentVariablesMasked({ globalEnvironments, activeGlobalEnvironmentUid }),
        globalEnvironments,
        activeGlobalEnvironmentUid
      };
    }
  );

/**
 * Memoized invalid parse count for a collection tree ({@link countInvalidItems} on `collection.items`).
 * Factory pattern: `const selectCount = useMemo(makeSelectInvalidItemCountForCollection, []);`
 */
export const makeSelectInvalidItemCountForCollection = () =>
  createSelector([selectCollectionItemsByUid], (items) => countInvalidItems(items));

/**
 * Memoized invalid parse count for a folder subtree only.
 * Pass the folder row's `item.items` so the cache is not busted by unrelated collection fields.
 */
export const makeSelectInvalidItemCountForFolder = () =>
  createSelector(
    [(_state, _collectionUid, folderItems) => folderItems],
    (folderItems) => countInvalidItems(folderItems)
  );
