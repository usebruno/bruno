import filter from 'lodash/filter';
import each from 'lodash/each';
import {
  findEnvironmentInCollection,
  flattenItems,
  hasRequestChanges,
  isItemARequest
} from 'utils/collections';

export const collectCollectionDrafts = (collection) => {
  if (!collection) {
    return [];
  }

  const drafts = [];

  if (collection.draft) {
    drafts.push({
      type: 'collection',
      name: collection.name,
      collectionUid: collection.uid
    });
  }

  if (collection.environmentsDraft) {
    const { environmentUid, variables } = collection.environmentsDraft;
    const environment = findEnvironmentInCollection(collection, environmentUid);
    if (environment && variables) {
      drafts.push({
        type: 'collection-environment',
        name: environment.name,
        environmentUid,
        variables,
        collectionUid: collection.uid
      });
    }
  }

  const items = flattenItems(collection.items);

  each(filter(items, (item) => item.type === 'folder' && item.draft), (folder) => {
    drafts.push({
      type: 'folder',
      name: folder.name,
      folderUid: folder.uid,
      collectionUid: collection.uid
    });
  });

  each(filter(items, (item) => isItemARequest(item) && hasRequestChanges(item)), (item) => {
    drafts.push({
      ...item,
      collectionUid: collection.uid
    });
  });

  each(filter(items, (item) => item.type === 'app' && hasRequestChanges(item)), (item) => {
    drafts.push({
      ...item,
      collectionUid: collection.uid
    });
  });

  return drafts;
};
