const { describe, it, expect, beforeAll, afterAll, beforeEach } = require('@jest/globals');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { stripAnsi } = require('./helpers/strip-ansi');
const { runCli, runCollection } = require('./helpers/run-cli');

describe('bru run --path-param', () => {
  let dir;
  let server;
  let request;
  const urls = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      urls.push(req.url);
      res.end('ok');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-path-param-'));
    fs.writeFileSync(path.join(dir, 'bruno.json'), JSON.stringify({ version: '1', name: 'paths', type: 'collection' }));
    request = `meta {
  name: user
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${server.address().port}/:team/users/:id?id={{id}}
  body: none
  auth: none
}

params:path {
  team: local
  id: 3
}
`;
    fs.writeFileSync(path.join(dir, 'user.bru'), request);
  });

  beforeEach(() => {
    urls.length = 0;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('overrides only named path parameters without editing the collection', async () => {
    await runCollection(dir, ['run', 'user.bru', '--env-var', 'id=query', '--path-param', 'id=006']);
    expect(urls).toEqual(['/local/users/006?id=query']);
    expect(fs.readFileSync(path.join(dir, 'user.bru'), 'utf8')).toBe(request);
  });

  it('keeps embedded equals signs and takes the last override for each name', async () => {
    await runCollection(dir, [
      'run', 'user.bru', '--path-param', 'id=4', '--path-param', 'team=a=b', '--path-param', 'id=5', '--env-var', 'id=query'
    ]);
    expect(urls).toEqual(['/a=b/users/5?id=query']);
  });

  it('leaves disabled and undeclared parameters alone', async () => {
    const disabled = request.replace('  id: 3', '  ~id: 3').replace('/:team/', '/:other/');
    fs.writeFileSync(path.join(dir, 'disabled.bru'), disabled);
    await runCollection(dir, ['run', 'disabled.bru', '--path-param', 'id=9', '--path-param', 'other=1', '--env-var', 'id=query']);
    expect(urls).toEqual(['/:other/users/:id?id=query']);
  });

  it('also overrides parameters in a request called by a script', async () => {
    const caller = request.replace('name: user', 'name: caller').replace('/:team/users/:id?id={{id}}', '/caller');
    fs.writeFileSync(path.join(dir, 'caller.bru'), caller + `
script:post-response {
  await bru.runRequest("user");
}
`);
    await runCollection(dir, ['run', 'caller.bru', '--path-param', 'id=9', '--env-var', 'id=query']);
    expect(urls).toEqual(['/caller', '/local/users/9?id=query']);
  });

  it('overrides OpenCollection path parameters too', async () => {
    const folder = path.join(dir, 'yaml');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'opencollection.yml'), 'opencollection: 1.0.0\ninfo:\n  name: paths\n');
    fs.writeFileSync(path.join(folder, 'user.yml'), `info:
  name: user
  type: http
  seq: 1
http:
  method: GET
  url: http://127.0.0.1:${server.address().port}/users/:id
  params:
    - name: id
      type: path
      value: '3'
`);
    await runCollection(folder, ['run', 'user.yml', '--path-param', 'id=6']);
    expect(urls).toEqual(['/users/6']);
  });

  it('rejects a malformed override before sending a request', async () => {
    const result = await runCli(['run', 'user.bru', '--path-param', 'id'], dir);
    expect(result.code).not.toBe(0);
    expect(stripAnsi(result.stderr)).toContain('--path-param expects name=value');
    expect(urls).toEqual([]);
  });
});
