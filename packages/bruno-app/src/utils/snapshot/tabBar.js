import { isTabBarView } from 'utils/tabs/visible';

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const isBarPosition = (value) => Number.isInteger(value) && value >= 0;

export const normalizeTabBar = (tabBar) => {
  if (!isPlainObject(tabBar)) {
    return null;
  }

  const { workspaceTabPositions, activeTabPosition, lastSaveNumber, tabBarView, workspaceTabState, ...unknownKeys } = tabBar;
  const normalized = { ...unknownKeys };

  if (isPlainObject(workspaceTabPositions)) {
    normalized.workspaceTabPositions = Object.fromEntries(
      Object.entries(workspaceTabPositions).filter(([, position]) => isBarPosition(position))
    );
  }
  if (isBarPosition(activeTabPosition)) {
    normalized.activeTabPosition = activeTabPosition;
  }
  if (isBarPosition(lastSaveNumber)) {
    normalized.lastSaveNumber = lastSaveNumber;
  }
  if (isTabBarView(tabBarView)) {
    normalized.tabBarView = tabBarView;
  }
  if (isPlainObject(workspaceTabState)) {
    normalized.workspaceTabState = Object.fromEntries(
      Object.entries(workspaceTabState).filter(([, state]) => isPlainObject(state))
    );
  }

  return normalized;
};
