import { findItemInCollection, findItemInCollectionByPathname, getTreePathFromCollectionToItem } from 'utils/collections';
import { getTabType } from 'providers/ReduxStore/slices/tabs/types';
import { getPlaceholderTabName, getSpecialTabTitle, getTabLabel } from './tabLabel';

const ROOT_ONLY_TAB_TYPES = new Set(['collection-settings', 'collection-overview', 'workspaceOverview']);
const ITEM_TAB_TYPES = new Set(['folder-settings', 'js', 'json', 'app']);

const EMPTY_TRAIL = Object.freeze({ crumbs: [], leafName: null });

const isPathInside = (pathname, rootPathname) => {
  if (!pathname || !rootPathname || pathname.length <= rootPathname.length || !pathname.startsWith(rootPathname)) {
    return false;
  }
  return pathname[rootPathname.length] === '/' || pathname[rootPathname.length] === '\\';
};

const getFolderCrumbsFromPathname = (pathname, collectionPathname) => {
  const rootPathname = (collectionPathname || '').replace(/[\\/]+$/, '');
  if (!isPathInside(pathname, rootPathname)) {
    return [];
  }
  return pathname
    .slice(rootPathname.length)
    .split(/[\\/]/)
    .filter(Boolean)
    .slice(0, -1)
    .map((name) => ({ name }));
};

const getFolderCrumbsOfItem = (collection, item) => getTreePathFromCollectionToItem(collection, item)
  .slice(0, -1)
  .map((folder) => ({ name: folder.name, folderUid: folder.uid }));

const findItemOfTab = (collection, tab) => {
  const itemUid = tab.type === 'folder-settings' ? tab.folderUid || tab.uid : tab.uid;
  return findItemInCollection(collection, itemUid)
    || (tab.pathname ? findItemInCollectionByPathname(collection, tab.pathname) : null);
};

const getExampleTrail = (tab, collection) => {
  const request = findItemInCollection(collection, tab.itemUid)
    || (tab.pathname ? findItemInCollectionByPathname(collection, tab.pathname) : null);
  if (!request) {
    return {
      crumbs: getFolderCrumbsFromPathname(tab.pathname, collection.pathname),
      leafName: tab.exampleName || tab.name || null
    };
  }

  const example = request.examples?.find((candidate) => candidate.uid === tab.uid);
  return {
    crumbs: [...getFolderCrumbsOfItem(collection, request), { name: request.name, requestUid: request.uid, requestType: request.type }],
    leafName: example?.name || tab.exampleName || tab.name || null
  };
};

export const getBreadcrumbTrail = (tab, collection) => {
  if (!tab || !collection || ROOT_ONLY_TAB_TYPES.has(tab.type)) {
    return EMPTY_TRAIL;
  }

  if (tab.type === 'response-example') {
    return getExampleTrail(tab, collection);
  }

  if (getTabType(tab.type).isRequest || ITEM_TAB_TYPES.has(tab.type)) {
    const item = findItemOfTab(collection, tab);
    if (!item) {
      return {
        crumbs: getFolderCrumbsFromPathname(tab.pathname, collection.pathname),
        leafName: getPlaceholderTabName(tab) || null
      };
    }
    return {
      crumbs: getFolderCrumbsOfItem(collection, item),
      leafName: getTabLabel(tab, { item, folder: item }).primary
    };
  }

  return { crumbs: [], leafName: getSpecialTabTitle(tab.type, tab.responseName || tab.tabName) || null };
};
