const { copyFile, writeFile } = require('node:fs/promises');
const { safeParseJSON, safeStringifyJSON, parseDataFromResponse } = require('../../utils/common');
const { getFiles } = require('../sqlite');
const { getPreferences } = require('../../store/preferences');

const JSON_CONTENT_TYPE = 'application/json';

class RequestResponseFiles {
  async write({ request = null, response = null, disableParsingResponseJson = false }) {
    const fileIds = { requestFileId: null, responseFileId: null, bodyFileId: null };

    if (request) {
      fileIds.requestFileId = await this.#writeEntry(safeStringifyJSON(request), JSON_CONTENT_TYPE);
    }

    if (response) {
      const { dataBuffer, data, ...rest } = response;
      if (dataBuffer) {
        fileIds.bodyFileId = await this.#writeEntry(Buffer.from(dataBuffer, 'base64'), this.#getContentType(rest.headers));
      }
      fileIds.responseFileId = await this.#writeEntry(safeStringifyJSON({ ...rest, disableParsingResponseJson }), JSON_CONTENT_TYPE);
    }

    return fileIds;
  }

  async read({ requestFileId, responseFileId, bodyFileId }, { storedIn, storedRequestUid, maxPreviewSizeMB = getPreferences().response.maxPreviewSizeMB }) {
    const files = getFiles().findMany([requestFileId, responseFileId, bodyFileId].filter(Boolean));
    const bodyFile = files.get(bodyFileId);
    const isBodyHeldBack = (bodyFile?.size ?? 0) > maxPreviewSizeMB * 1024 * 1024;
    const [request, response, body] = await Promise.all([
      files.get(requestFileId)?.read(),
      files.get(responseFileId)?.read(),
      isBodyHeldBack ? null : bodyFile?.read()
    ]);

    return {
      request: this.#parseJson(request),
      response: this.#rebuildResponse(response, body, isBodyHeldBack ? { storedIn, storedRequestUid } : null)
    };
  }

  async saveBody(fileIds, filePath) {
    if (!fileIds?.responseFileId) throw new Error('The stored response could not be found');

    const bodyFile = fileIds.bodyFileId ? getFiles().findMany([fileIds.bodyFileId]).get(fileIds.bodyFileId) : null;
    if (bodyFile?.path) {
      await copyFile(bodyFile.path, filePath);
    } else {
      await writeFile(filePath, bodyFile ? await bodyFile.read() : Buffer.alloc(0));
    }
  }

  remove(fileIdsList) {
    const ids = fileIdsList.flatMap(({ requestFileId, responseFileId, bodyFileId }) => [requestFileId, responseFileId, bodyFileId]).filter(Boolean);
    return Promise.all(ids.map((id) => getFiles().remove(id)));
  }

  async #writeEntry(data, contentType) {
    const entry = await getFiles().write(data, { contentType });
    return entry ? entry.id : null;
  }

  #parseJson(entry) {
    return entry ? safeParseJSON(Buffer.from(entry).toString()) : null;
  }

  #rebuildResponse(entry, body, heldBackLocation) {
    if (!entry) return null;

    const { disableParsingResponseJson, ...response } = this.#parseJson(entry);
    if (heldBackLocation) {
      return { ...response, data: null, dataBuffer: null, isBodyHeldBack: true, ...heldBackLocation };
    }

    const dataBuffer = body ? Buffer.from(body) : Buffer.alloc(0);
    const { data } = parseDataFromResponse({ data: dataBuffer, headers: response.headers || {} }, disableParsingResponseJson);
    return { ...response, data, dataBuffer: dataBuffer.toString('base64') };
  }

  #getContentType(headers) {
    const entries = headers && typeof headers === 'object' ? Object.entries(headers) : [];
    const found = entries.find(([name]) => String(name).toLowerCase() === 'content-type');
    return found ? found[1] : null;
  }
}

module.exports = { requestResponseFiles: new RequestResponseFiles() };
