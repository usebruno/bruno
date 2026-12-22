import { flattenItems } from 'utils/collections/index';

// Lookups shared by the events of one watcher batch, so each event doesn't search the whole tree or scan a folder.
// Each index is built on first use and answers as the linear search it replaces: the first match in tree order.
// Items the batch appends are added to them; an index whose items are renamed or moved is dropped and rebuilt.
export const createWatcherBatchLookup = () => {
  const pathnameIndexes = new Map();
  const childIndexes = new Map();
  // the items each indexed item belongs to
  const parents = new Map();

  const pathnameIndex = (collection) => {
    let index = pathnameIndexes.get(collection.uid);
    if (!index) {
      index = new Map();
      for (const item of flattenItems(collection.items)) {
        if (!index.has(item.pathname)) index.set(item.pathname, item);
      }
      pathnameIndexes.set(collection.uid, index);
    }
    return index;
  };

  const addChild = (index, items, item) => {
    if (item.type === 'folder' && !index.folders.has(item.filename)) index.folders.set(item.filename, item);
    if (!index.names.has(item.name)) index.names.set(item.name, item);
    if (!index.uids.has(item.uid)) index.uids.set(item.uid, item);
    parents.set(item, items);
  };

  const childIndex = (items) => {
    let index = childIndexes.get(items);
    if (!index) {
      index = { folders: new Map(), names: new Map(), uids: new Map() };
      for (const item of items) addChild(index, items, item);
      childIndexes.set(items, index);
    }
    return index;
  };

  return {
    findByPathname: (collection, pathname) => pathnameIndex(collection).get(pathname),
    findFolder: (items, filename) => childIndex(items).folders.get(filename),
    findByName: (items, name) => childIndex(items).names.get(name),
    findByUid: (items, uid) => childIndex(items).uids.get(uid),
    // `item` was appended to `items`, a folder's items in `collection`
    added: (collection, items, item) => {
      const index = childIndexes.get(items);
      if (index) addChild(index, items, item);
      const byPathname = pathnameIndexes.get(collection.uid);
      // an earlier item with the same pathname may come after the new one in tree order
      if (byPathname?.has(item.pathname)) pathnameIndexes.delete(collection.uid);
      else byPathname?.set(item.pathname, item);
    },
    // `item` was renamed in place; its pathname is unchanged
    renamed: (item) => {
      const items = parents.get(item);
      if (items) childIndexes.delete(items);
    },
    // an item of `items` in `collection` got a new name, filename or pathname
    changed: (collection, items) => {
      childIndexes.delete(items);
      pathnameIndexes.delete(collection.uid);
    }
  };
};
