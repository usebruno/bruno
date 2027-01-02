import { flattenSidebarTree } from './flattenSidebarTree';

let uid = 0;
const nextUid = (p) => `${p}-${++uid}`;
const request = (name, props = {}) => ({ uid: props.uid || nextUid('req'), name, type: 'http-request', seq: props.seq, request: {}, ...props });
const folder = (name, items = [], props = {}) => ({ uid: props.uid || nextUid('fol'), name, type: 'folder', seq: props.seq, items, ...props });
const app = (name, props = {}) => ({ uid: props.uid || nextUid('app'), name, type: 'app', seq: props.seq, ...props });
const collection = (name, items = [], props = {}) => ({ uid: props.uid || nextUid('col'), name, pathname: `/c/${name}`, mountStatus: 'mounted', isLoading: false, collapsed: false, items, ...props });
const loaded = (c) => ({ kind: 'loaded', collection: c });
const flatten = (entries, options) => flattenSidebarTree(entries, options).rows;
const kinds = (rows) => rows.map((r) => r.kind);
const names = (rows) => rows.map((r) => r.sortName);

beforeEach(() => { uid = 0; });

describe('flattenSidebarTree', () => {
  describe('ordering and depth', () => {
    it('emits collection header then folders -> apps -> requests', () => {
      const c = collection('C', [request('r1', { seq: 1 }), app('a1', { seq: 1 }), folder('f1', [], { seq: 1, collapsed: true })]);
      expect(kinds(flatten([loaded(c)]))).toEqual(['collection', 'folder', 'app', 'request']);
    });
    it('sorts requests/apps by seq, folders alphabetically', () => {
      const c = collection('C', [request('rB', { seq: 2 }), request('rA', { seq: 1 }), folder('zeta'), folder('alpha')]);
      const rows = flatten([loaded(c)]);
      expect(names(rows.filter((r) => r.kind === 'request'))).toEqual(['rA', 'rB']);
      expect(names(rows.filter((r) => r.kind === 'folder'))).toEqual(['alpha', 'zeta']);
    });
    it('stamps depth: header 0, top-level 1, nested 2', () => {
      const byName = Object.fromEntries(flatten([loaded(collection('C', [folder('f1', [request('r1')])]))]).map((r) => [r.sortName, r.depth]));
      expect(byName.C).toBe(0); expect(byName.f1).toBe(1); expect(byName.r1).toBe(2);
    });
  });

  it('drops transient items', () => {
    const c = collection('C', [request('real', { seq: 1 }), request('draft', { seq: 2, isTransient: true })]);
    expect(names(flatten([loaded(c)]).filter((r) => r.kind === 'request'))).toEqual(['real']);
  });

  describe('collapse', () => {
    it('collapsed collection = header only', () => {
      expect(kinds(flatten([loaded(collection('C', [request('r1')], { collapsed: true }))]))).toEqual(['collection']);
    });
    it('collapsed folder = row without subtree', () => {
      const rows = flatten([loaded(collection('C', [folder('f1', [request('hidden')], { collapsed: true })]))]);
      expect(kinds(rows)).toEqual(['collection', 'folder']);
      expect(names(rows)).not.toContain('hidden');
    });
  });

  describe('search', () => {
    it('includes only matching requests, force-expanded', () => {
      const c = collection('C', [folder('f1', [request('login'), request('logout')], { collapsed: true }), request('health')]);
      const r = names(flatten([loaded(c)], { searchText: 'log' }).filter((x) => x.kind === 'request'));
      expect(r).toEqual(expect.arrayContaining(['login', 'logout']));
      expect(r).not.toContain('health');
    });
    it('drops a collection with no matching request', () => {
      expect(flatten([loaded(collection('C', [request('health')]))], { searchText: 'zzz' })).toHaveLength(0);
    });
    it('hides a folder\'s matches when the folder is collapsed during search', () => {
      const c = collection('C', [folder('f1', [request('login')], { uid: 'f1' })]);
      const rows = flatten([loaded(c)], { searchText: 'login', searchCollapsedFolderUids: new Set(['f1']) });
      expect(kinds(rows)).toEqual(['collection', 'folder']);
    });
    it('includes a folder if it has a matching descendant', () => {
      const c = collection('C', [folder('match', [request('login')]), folder('nomatch', [request('health')])]);
      expect(names(flatten([loaded(c)], { searchText: 'login' }).filter((x) => x.kind === 'folder'))).toEqual(['match']);
    });
    it('excludes a folder whose own name matches when no request matches', () => {
      const c = collection('C', [folder('Accounts', [request('charge')]), folder('Other', [request('health')])]);
      const rows = flatten([loaded(c)], { searchText: 'account' });
      expect(names(rows.filter((x) => x.kind === 'folder'))).toEqual([]);
      expect(names(rows.filter((x) => x.kind === 'request'))).toEqual([]);
    });
    it('hides apps and empty-cta while searching', () => {
      const k = kinds(flatten([loaded(collection('C', [app('a'), request('login')]))], { searchText: 'login' }));
      expect(k).not.toContain('app');
      expect(k).not.toContain('empty-cta');
    });
    it('reveals a matching request\'s examples during search, even when collapsed', () => {
      const c = collection('C', [request('login', { collapsed: true, examples: [{ uid: 'ex1', name: 'ok' }] })]);
      const rows = flatten([loaded(c)], { searchText: 'login' });
      expect(kinds(rows)).toContain('example');
      expect(names(rows.filter((r) => r.kind === 'example'))).toEqual(['ok']);
    });
  });

  describe('empty-cta', () => {
    it('collection cta when mounted, empty, expanded', () => {
      const rows = flatten([loaded(collection('C', []))]);
      expect(kinds(rows)).toEqual(['collection', 'empty-cta']);
      expect(rows[1].depth).toBe(1);
      expect(rows[1].itemUid).toBeNull();
    });
    it('suppressed while loading or unmounted', () => {
      expect(kinds(flatten([loaded(collection('C', [], { isLoading: true }))]))).toEqual(['collection']);
      expect(kinds(flatten([loaded(collection('D', [], { mountStatus: 'unmounted' }))]))).toEqual(['collection']);
    });
    it('folder cta at depth+1 for an empty expanded folder', () => {
      const rows = flatten([loaded(collection('C', [folder('empty', [])]))]);
      const cta = rows.find((r) => r.kind === 'empty-cta');
      expect(cta.depth).toBe(2);
      expect(cta.itemUid).toBe(rows.find((r) => r.kind === 'folder').itemUid);
    });
  });

  it('emits a ghost row', () => {
    const rows = flatten([{ kind: 'ghost', entry: { path: '/repo/x', name: 'X' } }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'ghost', collectionPathname: '/repo/x', sortName: 'X', depth: 0 });
  });

  describe('examples', () => {
    it('emits example rows when expanded at request depth + 1', () => {
      const c = collection('C', [request('r1', { collapsed: false, examples: [{ uid: 'ex1', name: 'ok' }, { uid: 'ex2', name: 'err' }] })]);
      const rows = flatten([loaded(c)]);
      const ex = rows.filter((r) => r.kind === 'example');
      expect(names(ex)).toEqual(['ok', 'err']);
      const reqDepth = rows.find((r) => r.kind === 'request').depth;
      expect(ex.every((r) => r.depth === reqDepth + 1)).toBe(true);
    });
    it('omits example rows when not expanded', () => {
      const c = collection('C', [request('r1', { examples: [{ uid: 'ex1', name: 'ok' }] })]);
      expect(kinds(flatten([loaded(c)]))).not.toContain('example');
    });
  });

  describe('row ids are ancestor-scoped', () => {
    it('gives a request uid duplicated across two sibling folders two distinct row ids (the basic leaf-dup shape)', () => {
      const dupUid = 'dup-req';
      const c = collection('C', [
        folder('folder-a', [request('moved', { uid: dupUid })]),
        folder('folder-b', [request('moved', { uid: dupUid })])
      ]);
      const rows = flatten([loaded(c)]);
      const dupRows = rows.filter((r) => r.itemUid === dupUid);
      expect(dupRows).toHaveLength(2);
      expect(dupRows[0].id).not.toBe(dupRows[1].id);
    });

    it('gives the same item the same row id across renders when its parent is unchanged', () => {
      const c = collection('C', [folder('f1', [request('stable', { uid: 'stable-uid' })])]);
      const first = flatten([loaded(c)]).find((r) => r.itemUid === 'stable-uid');
      const second = flatten([loaded(c)]).find((r) => r.itemUid === 'stable-uid');
      expect(first.id).toBe(second.id);
    });

    it('distinguishes two top-level (root-parented) items with different uids', () => {
      const c = collection('C', [request('a', { uid: 'a-uid' }), request('b', { uid: 'b-uid' })]);
      const rows = flatten([loaded(c)]);
      const idA = rows.find((r) => r.itemUid === 'a-uid').id;
      const idB = rows.find((r) => r.itemUid === 'b-uid').id;
      expect(idA).not.toBe(idB);
    });

    it('distinguishes a descendant nested under two copies of the same duplicated ancestor folder (the duplicated-subtree shape)', () => {
      // A folder move temporarily duplicates the whole subtree with the same
      // uids at both locations.
      const dupFolderUid = 'dup-folder';
      const dupReqUid = 'dup-req';
      const c = collection('C', [
        folder('parent-a', [folder('moved', [request('nested', { uid: dupReqUid })], { uid: dupFolderUid })]),
        folder('parent-b', [folder('moved', [request('nested', { uid: dupReqUid })], { uid: dupFolderUid })])
      ]);
      const rows = flatten([loaded(c)]);

      const dupFolderRows = rows.filter((r) => r.itemUid === dupFolderUid && r.kind === 'folder');
      expect(dupFolderRows).toHaveLength(2);
      expect(dupFolderRows[0].id).not.toBe(dupFolderRows[1].id);

      const dupReqRows = rows.filter((r) => r.itemUid === dupReqUid);
      expect(dupReqRows).toHaveLength(2);
      expect(dupReqRows[0].id).not.toBe(dupReqRows[1].id);
    });

    it('distinguishes a uid duplicated between a top-level (root) position and a nested folder position (the root-vs-nested shape)', () => {
      const dupUid = 'dup-root-vs-nested';
      const c = collection('C', [
        request('moved', { uid: dupUid }),
        folder('holder', [request('moved', { uid: dupUid })])
      ]);
      const rows = flatten([loaded(c)]);
      const dupRows = rows.filter((r) => r.itemUid === dupUid);
      expect(dupRows).toHaveLength(2);
      expect(dupRows[0].id).not.toBe(dupRows[1].id);
    });
  });
});

describe('ancestry attributes', () => {
  it('stamps collectionId (slug) on every row of the collection', () => {
    const rows = flatten([loaded(collection('My Coll', [folder('f1', [request('r1')])]))]);
    expect(rows.every((r) => r.collectionId === 'my-coll')).toBe(true);
  });
  it('stamps parentName: folder name for a folder child, null at collection root', () => {
    const rows = flatten([loaded(collection('C', [request('top'), folder('f1', [request('nested')])]))]);
    expect(rows.find((r) => r.sortName === 'top').parentName).toBeNull();
    expect(rows.find((r) => r.sortName === 'f1').parentName).toBeNull();
    expect(rows.find((r) => r.sortName === 'nested').parentName).toBe('f1');
  });
  it('stamps collectionId + parentName (request name) on example rows', () => {
    const c = collection('My Coll', [request('r1', { collapsed: false, examples: [{ uid: 'ex1', name: 'ok' }] })]);
    const ex = flatten([loaded(c)]).find((r) => r.kind === 'example');
    expect(ex.collectionId).toBe('my-coll');
    expect(ex.parentName).toBe('r1');
  });
  it('stamps collectionId + parentName on empty-cta rows', () => {
    const rootCta = flatten([loaded(collection('Empty', []))]).find((r) => r.kind === 'empty-cta');
    expect(rootCta.collectionId).toBe('empty');
    expect(rootCta.parentName).toBeNull();
    const folderCta = flatten([loaded(collection('C', [folder('f1', [])]))]).find((r) => r.kind === 'empty-cta');
    expect(folderCta.parentName).toBe('f1');
  });
});

describe('object maps', () => {
  it('itemsByUid resolves folders, apps and requests to their live objects', () => {
    const r = request('r1', { uid: 'req-x' });
    const a = app('a1', { uid: 'app-x' });
    const f = folder('f1', [r], { uid: 'fol-x' });
    const { itemsByUid } = flattenSidebarTree([loaded(collection('C', [f, a]))]);
    expect(itemsByUid.get('fol-x')).toBe(f);
    expect(itemsByUid.get('app-x')).toBe(a);
    expect(itemsByUid.get('req-x')).toBe(r);
  });
  it('collectionsByUid resolves the collection to its live object', () => {
    const c = collection('C', [], { uid: 'col-x' });
    const { collectionsByUid } = flattenSidebarTree([loaded(c)]);
    expect(collectionsByUid.get('col-x')).toBe(c);
  });
  it('does not index items hidden by a collapsed parent (not walked)', () => {
    const { itemsByUid } = flattenSidebarTree([loaded(collection('C', [folder('f1', [request('hidden', { uid: 'req-h' })], { collapsed: true })]))]);
    expect(itemsByUid.has('req-h')).toBe(false);
  });
});

describe('row index maps', () => {
  it('maps item uid and collection uid to row index', () => {
    const c = collection('C', [request('r1', { uid: 'req-x' })], { uid: 'col-x' });
    const { rows, rowIndexByItemUid, rowIndexByCollectionUid } = flattenSidebarTree([loaded(c)]);
    expect(rows[rowIndexByItemUid.get('req-x')].kind).toBe('request');
    expect(rowIndexByCollectionUid.get('col-x')).toBe(0);
  });
  it('item-uid map targets the item row, not its example rows', () => {
    const c = collection('C', [request('r1', { uid: 'req-x', collapsed: false, examples: [{ uid: 'ex1', name: 'ok' }] })]);
    const { rows, rowIndexByItemUid } = flattenSidebarTree([loaded(c)]);
    expect(rows[rowIndexByItemUid.get('req-x')].kind).toBe('request');
  });
  it('indexes example rows by exampleUid', () => {
    const c = collection('C', [request('r1', { uid: 'req-x', collapsed: false, examples: [{ uid: 'ex1', name: 'ok' }] })]);
    const { rows, rowIndexByItemUid } = flattenSidebarTree([loaded(c)]);
    expect(rows[rowIndexByItemUid.get('ex1')].kind).toBe('example');
  });
});
