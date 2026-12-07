const { afterAll, beforeAll, describe, expect, it } = require('@jest/globals');
const fs = require('node:fs');
const path = require('node:path');

const { EXIT_STATUS } = require('../../src/constants');
const { runCli } = require('./helpers/run-cli');
const { startLocalServer } = require('./helpers/local-server');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

describe('CLI run path casing', () => {
  let collectionDir;
  let server;
  let requestCount = 0;

  beforeAll(async () => {
    collectionDir = createTmpDir('path-casing');
    server = await startLocalServer((_req, res) => {
      requestCount++;
      res.end('OK');
    });
    fs.writeFileSync(path.join(collectionDir, 'bruno.json'), JSON.stringify({
      version: '1',
      name: 'Path casing',
      type: 'collection'
    }));
    fs.mkdirSync(path.join(collectionDir, 'group'));
    fs.writeFileSync(path.join(collectionDir, 'group', 'ping.bru'), `
meta {
  name: Ping
  type: http
  seq: 1
}

get {
  url: ${server.baseUrl}/ping
  body: none
  auth: none
}
`);
  });

  afterAll(async () => {
    await server.close();
    removeTmpDir(collectionDir);
  });

  it.each(['group/ping.bru', 'GROUP/Ping.bru', 'GROUP'])('selects %s using the filesystem spelling', async (target) => {
    const targetExists = fs.existsSync(path.join(collectionDir, target));
    const before = requestCount;
    const result = await runCli(['run', target, '--noproxy'], collectionDir);

    if (targetExists) {
      expect(result.code).toBe(0);
      expect(requestCount - before).toBe(1);
    } else {
      expect(result.code).toBe(EXIT_STATUS.ERROR_FILE_NOT_FOUND);
      expect(result.stderr).toContain('Path not found');
      expect(requestCount).toBe(before);
    }
  });
});
