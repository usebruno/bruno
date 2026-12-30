import { getTabGroupKey } from './visible';

export const getCollectionGroups = (tabs, workspaceCollectionUid) => {
  const groupsByKey = new Map();
  tabs.forEach((tab) => {
    const collectionUid = getTabGroupKey(tab);
    if (!groupsByKey.has(collectionUid)) {
      groupsByKey.set(collectionUid, { collectionUid, isWorkspace: collectionUid === workspaceCollectionUid, tabUids: [] });
    }
    groupsByKey.get(collectionUid).tabUids.push(tab.uid);
  });

  const groups = [...groupsByKey.values()];
  return [...groups.filter((group) => group.isWorkspace), ...groups.filter((group) => !group.isWorkspace)];
};

export const pickTabToFocusInGroup = (group, activeTabUid) => (
  group.tabUids.includes(activeTabUid) ? activeTabUid : group.tabUids[0]
);

const normalizeSearchText = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const getSearchTerms = (query) => normalizeSearchText(query).split(/\s+/).filter(Boolean);

export const matchesSearchTerms = (texts, searchTerms) => {
  const searchableText = normalizeSearchText(texts.filter(Boolean).join(' '));
  return searchTerms.every((term) => searchableText.includes(term));
};
