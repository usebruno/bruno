const { randomUUID } = require('node:crypto');
const { omit } = require('lodash');
const { parseDataFromResponse } = require('../../utils/common');
const { getFiles, getStatements, withSecureDelete } = require('../sqlite');

const removeFiles = (ids) => Promise.allSettled(ids.filter(Boolean).map((id) => getFiles().remove(id)));
const removePayloads = (rows) => removeFiles(rows.flatMap((row) => [row.payload_file_id, row.body_file_id]));

const writeExchange = async (windowId, request, response, disableParsingResponseJson) => {
  const id = randomUUID();
  let payloadFileId = null;
  let bodyFileId = null;

  try {
    const { data, dataBuffer } = response;
    const hasBody = typeof dataBuffer === 'string';
    const metadata = omit(response, ['data', 'dataBuffer', 'sseChunks', 'cancelTokenUid', 'requestSent']);
    const payload = {
      request,
      response: hasBody ? metadata : { ...metadata, data },
      disableParsingResponseJson
    };
    const files = getFiles();
    payloadFileId = (await files.write(JSON.stringify(payload), { contentType: 'application/json' })).id;
    if (hasBody) {
      bodyFileId = (await files.write(Buffer.from(dataBuffer, 'base64'))).id;
    }
    getStatements().execute('insert_request_history', {
      id,
      window_id: windowId,
      payload_file_id: payloadFileId,
      body_file_id: bodyFileId
    });
    return id;
  } catch (error) {
    await removeFiles([payloadFileId, bodyFileId]);
    console.warn('[request history] Could not store exchange:', error.message);
    return null;
  }
};

const getRequestHistory = async (windowId, id) => {
  const row = getStatements().execute('get_request_history', { id, window_id: windowId });
  if (!row) return null;

  const files = getFiles();
  const [payload, body] = await Promise.all([
    files.read(row.payload_file_id),
    row.body_file_id ? files.read(row.body_file_id) : null
  ]);
  if (!payload) return null;

  const { request, response, disableParsingResponseJson } = JSON.parse(Buffer.from(payload).toString());
  if (body !== null) {
    const bytes = Buffer.from(body);
    response.dataBuffer = bytes.toString('base64');
    response.data = parseDataFromResponse({ data: bytes, headers: response.headers || {} }, disableParsingResponseJson).data;
  }
  return { request, response };
};

const deleteRequestHistory = (windowId, ids) => withSecureDelete(async () => {
  const rows = getStatements().execute('delete_request_history', { window_id: windowId, ids: JSON.stringify(ids) });
  await removePayloads(rows);
});

// Drain pre-existing rows before accepting history writes in this app session.
let startupCleanup = Promise.resolve();
const pendingWrites = new Set();
let closing = false;

const clearSession = () => withSecureDelete(async () => {
  let rows;
  do {
    rows = getStatements().execute('delete_request_history_batch');
    await removePayloads(rows);
  } while (rows.length === 100);
}).catch((error) => console.warn('[request history] Could not clean up session:', error.message));

const resetRequestHistory = () => {
  startupCleanup = clearSession();
  return startupCleanup;
};

const storeRequestHistory = async (...args) => {
  await startupCleanup;
  if (closing) return null;

  const write = writeExchange(...args);
  pendingWrites.add(write);
  try {
    return await write;
  } finally {
    pendingWrites.delete(write);
  }
};

const shutdownRequestHistory = async () => {
  closing = true;
  await startupCleanup;
  await Promise.allSettled(pendingWrites);
  await clearSession();
};

module.exports = {
  storeRequestHistory,
  getRequestHistory,
  deleteRequestHistory,
  resetRequestHistory,
  shutdownRequestHistory
};
