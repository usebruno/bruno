const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDatabase } = require('@usebruno/sqlite');

jest.mock('../sqlite', () => ({
  getStatements: jest.fn(),
  getFiles: jest.fn(),
  withSecureDelete: (callback) => callback()
}));

const { getFiles, getStatements } = require('../sqlite');
const { deleteRequestHistory, getRequestHistory, resetRequestHistory, storeRequestHistory } = require('./index');

const request = { method: 'GET', url: 'https://example.com/test' };
const body = Buffer.from('{"message":"example"}');
const response = {
  status: 200,
  headers: { 'content-type': 'application/json' },
  data: { message: 'example' },
  dataBuffer: body.toString('base64')
};

let filesDir;
let opened;

beforeEach(async () => {
  filesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-request-history-'));
  opened = createDatabase(':memory:', { filesDir, inlineMaxBytes: 16 });
  getStatements.mockReturnValue(opened.statements);
  getFiles.mockReturnValue(opened.files);
});

afterEach(async () => {
  opened.db.close();
  await fs.rm(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
});

it('loads a stored exchange and only allows its owning window to read or delete it', async () => {
  const id = await storeRequestHistory(1, request, response);
  expect(await getRequestHistory(1, id)).toEqual({ request, response });
  expect(await getRequestHistory(2, id)).toBeNull();
  await deleteRequestHistory(2, [id]);
  expect(await getRequestHistory(1, id)).not.toBeNull();
  await deleteRequestHistory(1, [id]);
  expect(await getRequestHistory(1, id)).toBeNull();
  expect(await fs.readdir(filesDir)).toEqual([]);
});

it('drains the previous session before accepting new writes', async () => {
  const previous = await storeRequestHistory(1, request, response);
  const cleanup = resetRequestHistory();
  const current = await storeRequestHistory(1, request, response, true);
  await cleanup;
  expect(await getRequestHistory(1, previous)).toBeNull();
  expect((await getRequestHistory(1, current)).response.data).toBe(body.toString());
});
