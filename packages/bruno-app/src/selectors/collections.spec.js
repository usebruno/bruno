import { buildTestState } from 'test-utils/buildTestState';
import {
  selectCollections,
  selectCollectionByUid,
  selectActiveWorkspace,
  makeSelectCollectionWithGlobals,
  makeSelectInvalidItemCountForCollection,
  makeSelectInvalidItemCountForFolder,
  selectCollectionsWithOpenTabs,
  selectItemGitStatus
} from './collections';

const request = (uid, name) => ({ uid, name, type: 'http-request', request: { url: `/${name}` } });

const buildState = () =>
  buildTestState({
    collections: {
      collections: [
        { uid: 'col-a', name: 'A', items: [{ uid: 'folder-1', type: 'folder', items: [request('req-1', 'one')] }] },
        { uid: 'col-b', name: 'B', items: [request('req-2', 'two')] }
      ]
    },
    globalEnvironments: {
      globalEnvironments: [
        { uid: 'genv-1', name: 'Global', variables: [{ name: 'host', value: 'https://x', enabled: true, secret: false }] }
      ],
      activeGlobalEnvironmentUid: 'genv-1'
    },
    workspaces: {
      workspaces: [{ uid: 'ws-1', name: 'One' }, { uid: 'ws-2', name: 'Two' }],
      activeWorkspaceUid: 'ws-2'
    }
  });

describe('selectors/collections', () => {
  it('selectCollectionByUid returns the stored reference, or undefined', () => {
    const state = buildState();
    expect(selectCollectionByUid(state, 'col-a')).toBe(state.collections.collections[0]);
    expect(selectCollectionByUid(state, 'nope')).toBeUndefined();
    expect(selectCollectionByUid(state, undefined)).toBeUndefined();
  });

  it('selectActiveWorkspace resolves the active uid', () => {
    expect(selectActiveWorkspace(buildState())).toEqual({ uid: 'ws-2', name: 'Two' });
  });

  it('selectCollections is the raw array reference', () => {
    const state = buildState();
    expect(selectCollections(state)).toBe(state.collections.collections);
  });

  describe('makeSelectCollectionWithGlobals', () => {
    it('grafts the active global environment onto the collection', () => {
      const select = makeSelectCollectionWithGlobals();
      const merged = select(buildState(), 'col-a');
      expect(merged.uid).toBe('col-a');
      expect(merged.globalEnvironmentVariables).toEqual({ host: 'https://x' });
      expect(merged.activeGlobalEnvironmentUid).toBe('genv-1');
      expect(merged.globalEnvironments).toHaveLength(1);
    });

    it('returns the same object while its inputs are unchanged', () => {
      const select = makeSelectCollectionWithGlobals();
      const state = buildState();
      expect(select(state, 'col-a')).toBe(select(state, 'col-a'));
    });

    it('recomputes when the collection reference changes and not when an unrelated slice does', () => {
      const select = makeSelectCollectionWithGlobals();
      const state = buildState();
      const first = select(state, 'col-a');

      const unrelated = { ...state, app: { ...state.app, isDragging: true } };
      expect(select(unrelated, 'col-a')).toBe(first);

      const edited = {
        ...state,
        collections: {
          ...state.collections,
          collections: state.collections.collections.map((c) => (c.uid === 'col-a' ? { ...c, name: 'A2' } : c))
        }
      };
      const second = select(edited, 'col-a');
      expect(second).not.toBe(first);
      expect(second.name).toBe('A2');
    });

    it('returns undefined for a missing collection', () => {
      expect(makeSelectCollectionWithGlobals()(buildState(), 'missing')).toBeUndefined();
    });
  });

  describe('makeSelectInvalidItemCountForCollection', () => {
    const broken = (uid, name) => ({
      uid,
      name,
      type: 'http-request',
      error: { message: 'parse failed' },
      request: { url: `/${name}` }
    });

    it('counts invalid nodes in the collection tree and ignores transient items', () => {
      const select = makeSelectInvalidItemCountForCollection();
      const state = buildTestState({
        collections: {
          collections: [
            {
              uid: 'col-invalid',
              name: 'Invalid',
              items: [
                broken('req-broken', 'broken'),
                { uid: 'req-ok', name: 'ok', type: 'http-request', request: { url: '/ok' } },
                { uid: 'req-transient', name: 'temp', type: 'http-request', isTransient: true, error: { message: 'x' }, request: { url: '/t' } }
              ]
            }
          ]
        }
      });
      expect(select(state, 'col-invalid')).toBe(1);
    });

    it('returns 0 for an unknown collection uid', () => {
      expect(makeSelectInvalidItemCountForCollection()(buildState(), 'missing')).toBe(0);
    });

    it('returns the same count when an unrelated collection changes', () => {
      const select = makeSelectInvalidItemCountForCollection();
      const state = buildTestState({
        collections: {
          collections: [
            { uid: 'col-a', name: 'A', items: [broken('r1', 'one')] },
            { uid: 'col-b', name: 'B', items: [request('r2', 'two')] }
          ]
        }
      });
      expect(select(state, 'col-a')).toBe(1);
      const next = {
        ...state,
        collections: {
          ...state.collections,
          collections: state.collections.collections.map((c) =>
            c.uid === 'col-b' ? { ...c, name: 'B renamed' } : c
          )
        }
      };
      expect(select(next, 'col-a')).toBe(1);
    });

    it('does not recompute when only collection.collapsed changes', () => {
      const items = [broken('r1', 'one')];
      const select = makeSelectInvalidItemCountForCollection();
      const state = buildTestState({
        collections: {
          collections: [{ uid: 'col-a', name: 'A', collapsed: false, items }]
        }
      });
      expect(select(state, 'col-a')).toBe(1);
      const toggled = buildTestState({
        collections: {
          collections: [{ uid: 'col-a', name: 'A', collapsed: true, items }]
        }
      });
      expect(select(toggled, 'col-a')).toBe(1);
      expect(select.recomputations()).toBe(1);
    });
  });

  describe('makeSelectInvalidItemCountForFolder', () => {
    it('counts invalid files in the folder items subtree passed from the row', () => {
      const select = makeSelectInvalidItemCountForFolder();
      const parentFolder = {
        uid: 'folder-parent',
        name: 'parent',
        type: 'folder',
        items: [
          { uid: 'req-nested', name: 'bad', type: 'http-request', error: { message: 'x' }, request: { url: '/b' } },
          { uid: 'folder-nested', name: 'nested', type: 'folder', items: [request('req-ok', 'ok')] }
        ]
      };
      const state = buildTestState({
        collections: {
          collections: [
            {
              uid: 'col-f',
              name: 'Tree',
              items: [
                parentFolder,
                { uid: 'req-root', name: 'root-bad', type: 'http-request', error: { message: 'y' }, request: { url: '/r' } }
              ]
            }
          ]
        }
      });
      expect(select(state, 'col-f', parentFolder.items)).toBe(1);
      expect(makeSelectInvalidItemCountForCollection()(state, 'col-f')).toBe(2);
    });

    it('returns 0 when folder items are omitted', () => {
      expect(makeSelectInvalidItemCountForFolder()(buildState(), 'col-a', undefined)).toBe(0);
    });
  });
});

describe('selectCollectionsWithOpenTabs', () => {
  const state = {
    workspaces: {
      activeWorkspaceUid: 'ws',
      workspaces: [{ uid: 'ws', scratchCollectionUid: 'scratch', collections: [{ path: '/payments' }, { path: '/users' }] }]
    },
    collections: {
      collections: [
        { uid: 'payments', pathname: '/payments', mountStatus: 'mounted', name: 'Payments' },
        { uid: 'users', pathname: '/users', mountStatus: 'mounted', name: 'Users' }
      ]
    },
    tabs: { tabs: [{ uid: 'u1', collectionUid: 'users' }, { uid: 'p1', collectionUid: 'payments' }], activeTabUid: 'u1' }
  };

  it('lists collections in the order their first tab was opened', () => {
    expect(selectCollectionsWithOpenTabs(state)).toEqual([{ uid: 'users', name: 'Users' }, { uid: 'payments', name: 'Payments' }]);
  });

  it('returns the same list when only unrelated state changes', () => {
    const first = selectCollectionsWithOpenTabs(state);
    const second = selectCollectionsWithOpenTabs({ ...state, tabs: { ...state.tabs, activeTabUid: 'p1' } });
    expect(second).toBe(first);
  });
});

describe('selectItemGitStatus', () => {
  const stateWithGitStatus = (gitStatus) =>
    buildTestState({ collections: { collections: [{ uid: 'col-git', name: 'Git', items: [], gitStatus }] } });

  it('returns the status of a changed file and null for an unchanged one', () => {
    const state = stateWithGitStatus({ '/c/users/list.bru': 'modified' });
    expect(selectItemGitStatus(state, 'col-git', '/c/users/list.bru', false)).toBe('modified');
    expect(selectItemGitStatus(state, 'col-git', '/c/users/get.bru', false)).toBeNull();
  });

  it('rolls a folder up to the shared status of its contents', () => {
    const state = stateWithGitStatus({ '/c/users/a.bru': 'added', '/c/users/nested/b.bru': 'added' });
    expect(selectItemGitStatus(state, 'col-git', '/c/users', true)).toBe('added');
  });

  it('rolls mixed statuses up to modified, and a conflict wins', () => {
    expect(
      selectItemGitStatus(stateWithGitStatus({ '/c/users/a.bru': 'added', '/c/users/b.bru': 'removed' }), 'col-git', '/c/users', true)
    ).toBe('modified');
    expect(
      selectItemGitStatus(stateWithGitStatus({ '/c/users/a.bru': 'added', '/c/users/b.bru': 'conflicted' }), 'col-git', '/c/users', true)
    ).toBe('conflicted');
  });

  it('does not match a sibling folder that shares a name prefix', () => {
    const state = stateWithGitStatus({ '/c/users-admin/a.bru': 'modified' });
    expect(selectItemGitStatus(state, 'col-git', '/c/users', true)).toBeNull();
  });

  it('matches Windows separators', () => {
    const state = stateWithGitStatus({ 'C:\\c\\users\\a.bru': 'modified' });
    expect(selectItemGitStatus(state, 'col-git', 'C:\\c\\users', true)).toBe('modified');
  });

  it('returns null when the collection has no git status', () => {
    expect(selectItemGitStatus(stateWithGitStatus(null), 'col-git', '/c/users', true)).toBeNull();
  });
});
