import { toRowPathKey } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';

export const putOpenCollectionsLast = (collections, openPathKeys) => {
  if (openPathKeys.size === 0) {
    return collections;
  }
  const closed = [];
  const open = [];
  collections.forEach((collection) => {
    (openPathKeys.has(toRowPathKey(collection)) ? open : closed).push(collection);
  });
  return open.length === 0 ? collections : [...closed, ...open];
};
