import { getTabType, normalizeTabType } from 'providers/ReduxStore/slices/tabs/types';

export const getDefaultRequestPaneTab = (type) => {
  if (type === 'grpc-request' || type === 'ws-request') {
    return 'body';
  }
  if (type === 'graphql-request') {
    return 'query';
  }
  if (type === 'folder-settings') {
    return 'headers';
  }
  return 'params';
};

const OPTIONAL_TAB_FIELDS = [
  'exampleUid',
  'itemUid',
  'data',
  'exampleName',
  'mockServerUid',
  'apiSpecPathname',
  'tabName',
  'name',
  'responseName',
  'savedRequestMethod',
  'tabUidToFocusOnClose',
  'tabState'
];

export const buildTab = (payload) => {
  const type = normalizeTabType(payload.type || 'request');
  const tab = {
    uid: payload.uid,
    collectionUid: payload.collectionUid,
    type,
    pathname: payload.pathname || null,
    requestPaneWidth: payload.requestPaneWidth ?? null,
    requestPaneHeight: payload.requestPaneHeight ?? null,
    requestPaneCollapsed: payload.requestPaneCollapsed ?? false,
    responsePaneCollapsed: payload.responsePaneCollapsed ?? false,
    requestPaneWidthBeforeCollapse: payload.requestPaneWidthBeforeCollapse ?? null,
    requestPaneHeightBeforeCollapse: payload.requestPaneHeightBeforeCollapse ?? null,
    requestPaneTab: payload.requestPaneTab || getDefaultRequestPaneTab(type),
    responsePaneTab: payload.responsePaneTab || 'response',
    responseFormat: payload.responseFormat ?? null,
    responseViewTab: payload.responseViewTab ?? null,
    responseFilter: payload.responseFilter ?? null,
    responseFilterExpanded: payload.responseFilterExpanded ?? false,
    gqlDocsOpen: payload.gqlDocsOpen ?? false,
    tableColumnWidths: payload.tableColumnWidths ?? {},
    scriptPaneTab: payload.scriptPaneTab ?? null,
    docsEditing: payload.docsEditing ?? false,
    docsMarkdownMode: payload.docsMarkdownMode ?? false,
    preview: payload.preview ?? getTabType(type).previewByDefault
  };

  if (payload.uid) {
    tab.folderUid = payload.folderUid || payload.uid;
  }

  OPTIONAL_TAB_FIELDS.forEach((field) => {
    if (payload[field] !== undefined && payload[field] !== null) {
      tab[field] = payload[field];
    }
  });

  if (typeof payload.exampleIndex === 'number') {
    tab.exampleIndex = payload.exampleIndex;
  }
  if (payload.isTransient) {
    tab.isTransient = true;
  }
  if (payload.openInEditMode) {
    tab.openInEditMode = true;
  }

  return tab;
};
