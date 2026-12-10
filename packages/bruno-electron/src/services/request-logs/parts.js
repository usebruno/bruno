const { copyFile, writeFile } = require('node:fs/promises');
const { safeParseJSON, safeStringifyJSON, parseDataFromResponse } = require('../../utils/common');
const { getFiles, withSecureDelete } = require('../sqlite');

const JSON_CONTENT_TYPE = 'application/json';

const writeEntry = async (data, contentType) => {
  const entry = await getFiles().write(data, { contentType });
  return entry ? entry.id : null;
};

const writeJson = (value) => writeEntry(safeStringifyJSON(value), JSON_CONTENT_TYPE);

const readJson = (bytes) => (bytes ? safeParseJSON(Buffer.from(bytes).toString()) : null);

const getContentType = (headers) => {
  const entries = headers && typeof headers === 'object' ? Object.entries(headers) : [];
  const found = entries.find(([name]) => String(name).toLowerCase() === 'content-type');
  return found ? found[1] : null;
};

const toBuffer = (dataBuffer) => (Buffer.isBuffer(dataBuffer) ? dataBuffer : Buffer.from(dataBuffer, 'base64'));

const writeBody = (dataBuffer, headers) => (dataBuffer ? writeEntry(toBuffer(dataBuffer), getContentType(headers)) : null);

const remove = (ids) => Promise.all(ids.filter(Boolean).map((id) => getFiles().remove(id)));

const writeAll = async (writes) => {
  const fileIds = {};
  try {
    for (const [column, write] of writes) {
      fileIds[column] = await write();
    }
    return fileIds;
  } catch (error) {
    await withSecureDelete(() => remove(Object.values(fileIds)));
    throw error;
  }
};

const writeRequest = (request) => {
  const { headers, data, dataBuffer, ...metadata } = request;
  return writeAll([
    ['request_metadata_file_id', () => writeJson(metadata)],
    ['request_headers_file_id', () => (headers ? writeJson(headers) : null)],
    ['request_body_file_id', () => writeBody(dataBuffer, headers)]
  ]);
};

const writeResponse = (response, { disableParsingResponseJson }) => {
  const { headers, data, dataBuffer, ...metadata } = response;
  return writeAll([
    ['response_metadata_file_id', () => writeJson({ ...metadata, disableParsingResponseJson })],
    ['response_headers_file_id', () => (headers ? writeJson(headers) : null)],
    ['response_body_file_id', () => writeBody(dataBuffer, headers)]
  ]);
};

const fileIdsOf = (row) => [
  row.requestMetadataFileId,
  row.requestHeadersFileId,
  row.requestBodyFileId,
  row.responseMetadataFileId,
  row.responseHeadersFileId,
  row.responseBodyFileId
];

const rebuildRequest = (metadata, headers, body) => {
  if (!metadata) return null;

  const request = headers ? { ...metadata, headers } : metadata;
  if (!body) return request;

  const dataBuffer = Buffer.from(body);
  const { data } = parseDataFromResponse({ data: dataBuffer, headers: request.headers || {} });
  return { ...request, data, dataBuffer: dataBuffer.toString('base64') };
};

const rebuildResponse = (metadata, headers, body, heldBackRequestUid) => {
  if (!metadata) return null;

  const { disableParsingResponseJson, ...rest } = metadata;
  const response = headers ? { ...rest, headers } : rest;
  if (heldBackRequestUid) {
    return { ...response, data: null, dataBuffer: null, isBodyHeldBack: true, storedRequestUid: heldBackRequestUid };
  }

  const dataBuffer = body ? Buffer.from(body) : Buffer.alloc(0);
  const { data } = parseDataFromResponse({ data: dataBuffer, headers: response.headers || {} }, disableParsingResponseJson);
  return { ...response, data, dataBuffer: dataBuffer.toString('base64') };
};

const read = async (row, { requestUid, maxPreviewSizeMB }) => {
  const files = getFiles().findMany(fileIdsOf(row).filter(Boolean));
  const responseBody = files.get(row.responseBodyFileId);
  const isBodyHeldBack = (responseBody?.size ?? 0) > maxPreviewSizeMB * 1024 * 1024;
  const readFile = (id) => files.get(id)?.read() ?? null;

  const [requestMetadata, requestHeaders, requestBody, responseMetadata, responseHeaders, body] = await Promise.all([
    readFile(row.requestMetadataFileId),
    readFile(row.requestHeadersFileId),
    readFile(row.requestBodyFileId),
    readFile(row.responseMetadataFileId),
    readFile(row.responseHeadersFileId),
    isBodyHeldBack ? null : readFile(row.responseBodyFileId)
  ]);

  return {
    request: rebuildRequest(readJson(requestMetadata), readJson(requestHeaders), requestBody),
    response: rebuildResponse(readJson(responseMetadata), readJson(responseHeaders), body, isBodyHeldBack ? requestUid : null)
  };
};

const saveResponseBody = async (row, filePath) => {
  if (!row?.responseMetadataFileId) throw new Error('The stored response could not be found');

  const bodyFile = row.responseBodyFileId ? getFiles().findMany([row.responseBodyFileId]).get(row.responseBodyFileId) : null;
  if (bodyFile?.path) {
    await copyFile(bodyFile.path, filePath);
  } else {
    await writeFile(filePath, bodyFile ? await bodyFile.read() : Buffer.alloc(0));
  }
};

const readMany = async (ids) => {
  const files = getFiles().findMany(ids.filter(Boolean));
  return new Map(await Promise.all([...files].map(async ([id, file]) => [id, Buffer.from(await file.read())])));
};

module.exports = { writeEntry, writeRequest, writeResponse, fileIdsOf, read, readMany, saveResponseBody, remove };
