const { describe, it, expect, beforeAll, afterAll } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('../helpers/run-cli');

const NETWORK_TIMEOUT = 30000;

describe('CLI run — OAuth2 token source', () => {
  let server;
  let port;
  let authorization;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/token') {
        res.end(JSON.stringify({ id_token: 'the-id-token', token_type: 'Bearer', expires_in: 3600 }));
        return;
      }
      authorization = req.headers.authorization;
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends the id_token when the token source is id_token', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-oauth2-id-token-'));
    try {
      fs.writeFileSync(path.join(dir, 'bruno.json'), JSON.stringify({ version: '1', name: 'oauth2-id-token', type: 'collection' }));
      fs.writeFileSync(path.join(dir, 'request.bru'), `meta {
  name: request
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${port}/api
  body: none
  auth: oauth2
}

auth:oauth2 {
  grant_type: password
  access_token_url: http://127.0.0.1:${port}/token
  username: user
  password: pass
  client_id: client
  client_secret: secret
  credentials_placement: basic_auth_header
  credentials_id: credentials
  token_source: id_token
  token_placement: header
  token_header_prefix: Bearer
  auto_fetch_token: true
  auto_refresh_token: false
}
`);

      const { code, stdout, stderr } = await runCli(['run', 'request.bru', '--noproxy'], dir);

      expect({ code, stdout, stderr }).toEqual(expect.objectContaining({ code: 0 }));
      expect(authorization).toBe('Bearer the-id-token');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, NETWORK_TIMEOUT);
});
