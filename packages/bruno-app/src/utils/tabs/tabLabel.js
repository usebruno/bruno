import { getTabType, OWNER_NAME_POSITION } from 'providers/ReduxStore/slices/tabs/types';

const PROTOCOL_LABELS = {
  'grpc-request': 'gRPC',
  'ws-request': 'WS',
  'graphql-request': 'GQL'
};

const FILE_ITEM_TYPES = ['js', 'json'];

export const getRequestTabMethod = (item) => {
  if (!item) {
    return undefined;
  }
  if (PROTOCOL_LABELS[item.type]) {
    return PROTOCOL_LABELS[item.type];
  }
  return item.draft ? item.draft.request?.method : item.request?.method;
};

export const getMethodLabelColor = (theme, method = '') => ({ ...theme.request.methods, ...theme.request })[method.toLowerCase()];

export const getSavedRequestMethod = (item) => (item ? getRequestTabMethod({ ...item, draft: null }) : undefined);

const getFileNameWithoutExtension = (pathname) => {
  const fileName = pathname.split(/[\\/]/).pop() || '';
  const extensionIndex = fileName.lastIndexOf('.');
  return extensionIndex > 0 ? fileName.slice(0, extensionIndex) : fileName;
};

export const getPlaceholderTabName = (tab) => tab.name || (tab.pathname ? getFileNameWithoutExtension(tab.pathname) : '');

export const getSpecialTabTitle = (type, tabName) => {
  const label = getTabType(type).label;
  if (!label) {
    return tabName || '';
  }
  return label.usesTabName ? tabName || label.text : label.text;
};

export const getSpecialTabLabel = (type, { tabName, ownerName } = {}) => {
  const title = getSpecialTabTitle(type, tabName);
  const ownerNamePosition = getTabType(type).label?.ownerNamePosition;
  if (!ownerNamePosition || !ownerName) {
    return { primary: title, secondary: '' };
  }

  switch (ownerNamePosition) {
    case OWNER_NAME_POSITION.INSTEAD_OF_TITLE:
      return { primary: ownerName, secondary: '' };
    case OWNER_NAME_POSITION.BEFORE_TITLE:
      return { primary: ownerName, secondary: title };
    default:
      return { primary: title, secondary: ownerName };
  }
};

const getNameFromTab = (tab) => {
  const label = getTabType(tab.type).label;
  return label?.getTabName ? label.getTabName(tab) : tab.tabName;
};

export const getTabLabel = (tab, { item, folder, example, tabName, ownerName } = {}) => {
  const tabType = getTabType(tab.type);

  if (tabType.isRequest || FILE_ITEM_TYPES.includes(tab.type) || tab.type === 'app') {
    if (!item) {
      return { method: tab.savedRequestMethod, primary: getPlaceholderTabName(tab), secondary: '', isPending: true };
    }
    if (FILE_ITEM_TYPES.includes(item.type)) {
      return { primary: `${item.name}.${item.type}`, secondary: '' };
    }
    return { method: item.type === 'app' ? undefined : getRequestTabMethod(item), primary: item.name, secondary: '' };
  }

  if (tab.type === 'response-example') {
    return { primary: example?.name || tab.exampleName || tab.name || '', secondary: '', isPending: !example };
  }

  if (tab.type === 'folder-settings') {
    return folder
      ? { primary: folder.name, secondary: '' }
      : { primary: getPlaceholderTabName(tab), secondary: '', isPending: true };
  }

  return getSpecialTabLabel(tab.type, { tabName: tabName ?? getNameFromTab(tab), ownerName });
};

export const getTabLabelTitle = ({ primary, secondary }) => (secondary ? `${primary} (${secondary})` : primary);
