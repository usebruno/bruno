let mockNextId = 0;
jest.mock('nanoid', () => ({
  customAlphabet: () => () => `id-${mockNextId++}`
}));

import reducer, { collectionAddBatchEvent, collectionAddDirectoryEvent, collectionAddFileEvent } from 'providers/ReduxStore/slices/collections';

const ROOT = '/cols/api';

const initialState = () => ({ collections: [{ uid: 'c1', pathname: ROOT, items: [], environments: [] }], tempDirectories: {} });

const meta = (pathname, extra = {}) => ({ collectionUid: 'c1', pathname: `${ROOT}/${pathname}`, name: pathname.split('/').pop(), ...extra });
const addDir = (pathname, uid) => ({ type: 'addDir', payload: { meta: meta(pathname, { uid }) } });
const folderRoot = (dir, name, seq) => ({
  type: 'addFile',
  payload: { meta: meta(`${dir}/folder.yml`, { folderRoot: true }), data: { meta: { name, seq } } }
});
const request = (pathname, uid, name = pathname.split('/').pop()) => ({
  type: 'addFile',
  payload: { meta: meta(pathname), data: { uid, name, type: 'http-request', seq: 1, request: { method: 'GET', url: `https://example.com/${uid}` } } }
});

const applyOneByOne = (state, events) => events.reduce((current, { type, payload }) => {
  return reducer(current, type === 'addDir' ? collectionAddDirectoryEvent({ dir: payload }) : collectionAddFileEvent({ file: payload }));
}, state);

const applyInBatches = (state, batches) => batches.reduce((current, events) => reducer(current, collectionAddBatchEvent({ events })), state);

// a batch must leave the same tree as its events applied one at a time
const expectSameTree = (...batches) => {
  mockNextId = 0;
  const expected = applyOneByOne(initialState(), batches.flat());
  mockNextId = 0;
  const actual = applyInBatches(initialState(), batches);
  expect(actual.collections[0].items).toEqual(expected.collections[0].items);
  return actual.collections[0].items;
};

describe('collectionAddBatchEvent', () => {
  it('builds nested folders with their folder files and requests', () => {
    const items = expectSameTree([
      addDir('users', 'f1'),
      folderRoot('users', 'Users', 2),
      request('users/list.yml', 'r1'),
      addDir('users/admin', 'f2'),
      folderRoot('users/admin', 'Admins', 1),
      request('users/admin/get.yml', 'r2'),
      request('users/list.yml', 'r3'),
      request('top.yml', 'r4')
    ]);

    expect(items.map((item) => item.name)).toEqual(['Users', 'top.yml']);
    expect(items[0].items.map((item) => item.name)).toEqual(['list.yml', 'Admins']);
    expect(items[0].items[1].items.map((item) => item.uid)).toEqual(['r2']);
  });

  it('sees a folder renamed by its folder file when matching later files by name', () => {
    expectSameTree([
      addDir('a', 'f1'),
      request('a/x.yml', 'r1'),
      folderRoot('a', 'b.yml'),
      request('b.yml', 'r2')
    ]);
  });

  it('finds the first folder with a path when a file arrived before its folder', () => {
    const items = expectSameTree([
      addDir('a', 'f1'),
      folderRoot('a', 'A'),
      request('late/x.yml', 'r1'),
      addDir('late', 'f2'),
      folderRoot('late', 'Late')
    ]);

    expect(items.map((item) => item.name)).toEqual(['A', 'Late', 'late']);
  });

  it('updates a renamed request in place and keeps finding it by its new name', () => {
    expectSameTree([
      addDir('a', 'f1'),
      request('a/old.yml', 'r1'),
      request('a/new.yml', 'r1'),
      request('a/new.yml', 'r2'),
      request('a/old.yml', 'r3')
    ]);
  });

  it('applies files sent again once parsed in the background', () => {
    const items = expectSameTree([
      addDir('a', 'f1'),
      request('a/x.yml', 'r1', 'X'),
      request('a/y.yml', 'r2', 'Y'),
      request('a/x.yml', 'r1', 'X'),
      request('a/x.yml', 'r1', 'X'),
      request('a/y.yml', 'r2', 'Y'),
      folderRoot('a', 'A')
    ]);

    expect(items[0].items.map((item) => item.uid)).toEqual(['r1', 'r2']);
  });

  it('adds to a tree loaded by an earlier batch', () => {
    expectSameTree(
      [addDir('a', 'f1'), request('a/one.yml', 'r1'), addDir('b', 'f2')],
      [folderRoot('a', 'A'), request('a/two.yml', 'r2'), request('b/three.yml', 'r3'), folderRoot('b', 'B')]
    );
  });
});
