const { describe, it, expect } = require('@jest/globals');
const { filterRequestsWithTests } = require('../../src/utils/request');

const testScript = 'test("inherited", () => {});';
const request = (pathname, fields = {}) => ({
  type: 'http-request',
  pathname,
  request: { tests: '', script: {}, assertions: [], ...fields }
});
const folder = (pathname, fields, items) => ({
  type: 'folder',
  pathname,
  root: { request: fields },
  items
});

describe('filterRequestsWithTests', () => {
  it.each([
    { tests: testScript },
    { script: { req: testScript } },
    { script: { res: testScript } }
  ])('includes inherited collection tests without expanding the selected call stack', (rootRequest) => {
    const first = request('/collection/first.bru');
    const second = request('/collection/folder/second.bru');
    const collection = {
      root: { request: rootRequest },
      items: [first, folder('/collection/folder', {}, [second])]
    };

    expect(filterRequestsWithTests([second], collection)).toEqual([second]);
    expect(filterRequestsWithTests([first, second], collection)).toEqual([first, second]);
  });

  it.each([
    { tests: testScript },
    { script: { req: testScript } },
    { script: { res: testScript } }
  ])('inherits ancestor folder tests without selecting sibling requests', (folderRequest) => {
    const nested = request('/collection/folder/nested/ping.bru');
    const sibling = request('/collection/plain.bru');
    const collection = {
      items: [
        folder('/collection/folder', folderRequest, [
          folder('/collection/folder/nested', {}, [nested])
        ]),
        sibling
      ]
    };

    expect(filterRequestsWithTests([sibling, nested], collection)).toEqual([nested]);
  });

  it.each(['collection', 'folder'])('excludes standalone app items with inherited %s tests', (scope) => {
    const app = { type: 'app', pathname: '/collection/folder/app.yml', request: null };
    const missingRequest = { type: 'script', pathname: '/collection/folder/script.yml' };
    const child = request('/collection/folder/child.yml');
    const items = [app, missingRequest, child];
    const collection = {
      root: { request: scope === 'collection' ? { tests: testScript } : {} },
      items: [folder('/collection/folder', scope === 'folder' ? { tests: testScript } : {}, items)]
    };

    expect(filterRequestsWithTests(items, collection)).toEqual([child]);
  });

  it('uses draft roots when present, like request preparation', () => {
    const child = request('/collection/folder/child.bru');
    const parent = folder('/collection/folder', { tests: testScript }, [child]);
    parent.draft = { request: {} };
    const collection = { root: { request: { tests: testScript } }, draft: { root: { request: {} } }, items: [parent] };

    expect(filterRequestsWithTests([child], collection)).toEqual([]);

    parent.draft.request.tests = testScript;
    expect(filterRequestsWithTests([child], collection)).toEqual([child]);
  });

  it('keeps own tests and enabled assertions but ignores inactive assertions and comments', () => {
    const ownTest = request('/collection/test.bru', { tests: testScript });
    const ownAssert = request('/collection/assert.bru', { assertions: [{ enabled: true }] });
    const inactive = request('/collection/inactive.bru', { assertions: [{ enabled: false }] });
    const commented = request('/collection/comment.bru', { script: { req: '// test("ignored", () => {});' } });
    const items = [commented, ownAssert, inactive, ownTest];

    expect(filterRequestsWithTests(items, { items })).toEqual([ownAssert, ownTest]);
  });
});
