import find from 'lodash/find';
import { getTabType } from 'providers/ReduxStore/slices/tabs/types';

export const isItemARequest = (item) => {
  return item.hasOwnProperty('request') && ['http-request', 'graphql-request', 'grpc-request', 'ws-request'].includes(item.type);
};

export const isItemAFolder = (item) => {
  return !item.hasOwnProperty('request') && item.type === 'folder';
};

export const itemIsOpenedInTabs = (item, tabs) => {
  return find(tabs, (t) => t.uid === item.uid);
};

export const getActiveScriptTab = (scriptPaneTab, requestScript) => {
  if (scriptPaneTab) return scriptPaneTab;
  const hasPreRequestScript = requestScript && requestScript.trim().length > 0;
  return hasPreRequestScript ? 'pre-request' : 'post-response';
};

export const getWorkspaceTab = (scratchCollectionUid, type) => ({
  uid: `${scratchCollectionUid}-${getTabType(type).persist?.workspaceTabUidSuffix || type}`,
  collectionUid: scratchCollectionUid,
  type
});
