import { tabStateModeMiddleware } from './middleware';
import { setKeepInMemory } from 'utils/common/indexdbStorage';

jest.mock('utils/common/indexdbStorage', () => ({
  TAB_STATE_STORAGE: { INDEXEDDB: 'indexeddb', VSCODE: 'vscode' },
  setKeepInMemory: jest.fn()
}));

const runAction = (action, preferences) => {
  const next = jest.fn(() => 'result');
  const getState = () => ({ app: { preferences } });
  const result = tabStateModeMiddleware({ getState })(next)(action);
  return { next, result };
};

describe('tabStateModeMiddleware', () => {
  beforeEach(() => {
    setKeepInMemory.mockClear();
  });

  it('keeps tab state in memory when VS Code style is selected', () => {
    const action = { type: 'app/updatePreferences' };
    const { next, result } = runAction(action, { general: { tabStateStorage: 'vscode' } });

    expect(next).toHaveBeenCalledWith(action);
    expect(result).toBe('result');
    expect(setKeepInMemory).toHaveBeenCalledWith(true);
  });

  it('moves tab state to IndexedDB when IndexedDB is selected or nothing is saved', () => {
    runAction({ type: 'app/updatePreferences' }, { general: { tabStateStorage: 'indexeddb' } });
    runAction({ type: 'app/updatePreferences' }, {});

    expect(setKeepInMemory.mock.calls).toEqual([[false], [false]]);
  });

  it('ignores other actions', () => {
    runAction({ type: 'tabs/focusTab' }, { general: { tabStateStorage: 'vscode' } });

    expect(setKeepInMemory).not.toHaveBeenCalled();
  });
});
