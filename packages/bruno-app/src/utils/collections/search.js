import { isItemARequest } from './index';

const matchesSearchTerm = (value, searchTerm) => Boolean(value?.toLowerCase().includes(searchTerm));

const isFolder = (item) => item?.type === 'folder';

const findMatchingItem = (items, searchTerm) => {
  for (const item of items ?? []) {
    if (isItemARequest(item) && !item.isTransient && (matchesSearchTerm(item.name, searchTerm) || matchesSearchTerm(item.request?.url, searchTerm))) {
      return item;
    }
    if (isFolder(item) && !item.isTransient) {
      const found = findMatchingItem(item.items, searchTerm);
      if (found) return found;
    }
  }
};

export const doesRequestMatchSearchText = (request, searchText = '') => {
  const searchTerm = searchText.trim().toLowerCase();
  return matchesSearchTerm(request?.name, searchTerm) || matchesSearchTerm(request?.request?.url, searchTerm);
};

export const doesFolderHaveItemsMatchSearchText = (item, searchText = '') => {
  const searchTerm = searchText.trim().toLowerCase();
  return Boolean(findMatchingItem(item.items, searchTerm));
};

export const doesCollectionHaveItemsMatchingSearchText = (collection, searchText = '') => {
  const searchTerm = searchText.trim().toLowerCase();
  return Boolean(findMatchingItem(collection.items, searchTerm));
};
