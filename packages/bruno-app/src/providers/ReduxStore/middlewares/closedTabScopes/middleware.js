import { markTabScopesClosed } from 'hooks/usePersistedState/PersistedScopeProvider';

const tabCloseActions = ['tabs/closeTabs', 'tabs/closeAllCollectionTabs'];

const getTabUids = (state) => state.tabs.tabs.map((tab) => tab.uid);

export const closedTabScopesMiddleware = ({ getState }) => (next) => (action) => {
  if (!tabCloseActions.includes(action.type)) {
    return next(action);
  }

  const tabUidsBefore = getTabUids(getState());
  const result = next(action);
  const remainingTabUids = getTabUids(getState());
  markTabScopesClosed(tabUidsBefore.filter((tabUid) => !remainingTabUids.includes(tabUid)));
  return result;
};
