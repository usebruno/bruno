const { describe, it, expect } = require('@jest/globals');
const { mergeVars } = require('../../../src/utils/collection');
const interpolateVars = require('../../../src/runner/interpolate-vars');

const scope = (value, enabled = true) => ({
  root: { request: { vars: { req: [{ name: 'BASE', value, enabled }] } } }
});

const folder = (value, enabled) => ({ type: 'folder', ...scope(value, enabled) });

describe('mergeVars with self-referencing folder variables', () => {
  it('extends the collection URL once without changing the stored template', () => {
    const collection = scope('http://localhost:9090');
    const child = folder('{{BASE}}/folder');
    const request = { url: '{{BASE}}', vars: {} };

    mergeVars(collection, request, [child, { type: 'http-request', request }]);

    expect(interpolateVars(request).url).toBe('http://localhost:9090/folder');
    expect(request.vars.req[0].value).toBe('http://localhost:9090/folder');
    expect(child.root.request.vars.req[0].value).toBe('{{BASE}}/folder');
  });

  it('uses the nearest enabled parent and leaves other references for runtime interpolation', () => {
    const collection = scope('https://{{host}}');
    const request = { url: '{{BASE}}' };
    const folders = [folder('{{BASE}}/api'), folder('disabled', false), folder('{{BASE}}/{{version}}')];

    mergeVars(collection, request, folders);

    expect(interpolateVars(request, { version: 'v2' }, { host: 'example.com' }).url).toBe('https://example.com/api/v2');
  });

  it('reads the parent scope even when the same folder contains duplicate names', () => {
    const child = folder('first');
    child.root.request.vars.req.push({ name: 'BASE', value: '{{BASE}}/last', enabled: true });
    const request = { url: '{{BASE}}' };

    mergeVars(scope('parent'), request, [child]);

    expect(interpolateVars(request).url).toBe('parent/last');
  });

  it('keeps the template when there is no inherited value', () => {
    const request = {};
    mergeVars(scope('disabled', false), request, [folder('{{BASE}}/folder')]);
    expect(request.folderVariables.BASE).toBe('{{BASE}}/folder');
  });
});
