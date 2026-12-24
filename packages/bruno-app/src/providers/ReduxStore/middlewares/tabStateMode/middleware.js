import get from 'lodash/get';
import { TAB_STATE_STORAGE, setKeepInMemory } from 'utils/common/indexdbStorage';

export const tabStateModeMiddleware = ({ getState }) => (next) => (action) => {
  const result = next(action);
  if (action.type === 'app/updatePreferences') {
    setKeepInMemory(get(getState().app.preferences, 'general.tabStateStorage') === TAB_STATE_STORAGE.VSCODE);
  }
  return result;
};
