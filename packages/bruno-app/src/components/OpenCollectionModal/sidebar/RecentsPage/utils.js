import { toPathKey } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';

// Sorts rows so the most recently used comes first.
const byNewestFirst = (a, b) => b.updatedAt - a.updatedAt;

// The time to show for an open collection: its recorded open time, or when it was loaded if Recents has no open time for it.
const getOpenedTime = (recent, importedAt) => (recent?.lastEvent === 'opened' ? recent.updatedAt : importedAt);

// Whether two lists of open collections would produce the same Recents rows.
export const isSameOpenCollections = (previous, next) =>
  previous.length === next.length
  && previous.every((collection, index) =>
    collection.pathname === next[index].pathname
    && collection.name === next[index].name
    && collection.importedAt === next[index].importedAt);

// Builds the Recents rows: the recorded collections and the ones open in this workspace, newest first.
export const mergeRecentsWithOpenCollections = (recents, openCollections) => {
  const recentByPathKey = new Map(recents.map((recent) => [toPathKey(recent.path), recent]));
  const openPathKeyList = openCollections.map((collection) => toPathKey(collection.pathname));
  const openPathKeys = new Set(openPathKeyList);

  const openRows = openCollections
    .map((collection, index) => ({
      path: collection.pathname,
      name: collection.name,
      updatedAt: getOpenedTime(recentByPathKey.get(openPathKeyList[index]), collection.importedAt),
      lastEvent: 'opened'
    }))
    .sort(byNewestFirst);
  const notOpenRows = recents.filter((recent) => !openPathKeys.has(toPathKey(recent.path)));

  const rows = [];
  let nextOpenRowIndex = 0;
  notOpenRows.forEach((recent) => {
    while (nextOpenRowIndex < openRows.length && openRows[nextOpenRowIndex].updatedAt >= recent.updatedAt) {
      rows.push(openRows[nextOpenRowIndex]);
      nextOpenRowIndex += 1;
    }
    rows.push(recent);
  });
  rows.push(...openRows.slice(nextOpenRowIndex));

  return {
    rows,
    openPathKeys,
    unrecordedOpenPathKeys: new Set(openPathKeyList.filter((key) => !recentByPathKey.has(key)))
  };
};
