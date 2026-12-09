const { safeParseJSON, safeStringifyJSON } = require('../../utils/common');
const { getStatements, withSecureDelete } = require('../sqlite');
const { requestResponseFiles } = require('../request-response-files');

// The caller owns transactions: it opens an exchange in the same transaction that adds its entry, so
// an exchange is never left without one.
class RequestExchanges {
  // An exchange that is already open keeps its first request.
  open(requestUid, request) {
    return getStatements().execute('insert_request_exchange', {
      request_uid: requestUid,
      request_method: request.method ?? null,
      request_url: request.url ?? null,
      created_at: Date.now()
    }).changes > 0;
  }

  async store({ requestUid, request, response, disableParsingResponseJson, tests, assertions }) {
    try {
      if (request) {
        const fileIds = await requestResponseFiles.write({ request });
        return this.#updateFiles(requestUid, fileIds, { request_file_id: fileIds.requestFileId });
      }
      if (response) {
        const fileIds = await requestResponseFiles.write({ response, disableParsingResponseJson });
        return this.#updateFiles(requestUid, fileIds, {
          response_status: response.status ?? null,
          response_status_text: response.statusText ?? (response.error ? 'Error' : null),
          round_trip_ms: response.duration ?? null,
          response_size: response.size ?? null,
          response_file_id: fileIds.responseFileId,
          response_body_file_id: fileIds.bodyFileId
        });
      }
      return this.#update(requestUid, tests ? { tests: safeStringifyJSON(tests) } : { assertions: safeStringifyJSON(assertions) });
    } catch (error) {
      console.error('[request] failed to store exchange', requestUid, error);
      return false;
    }
  }

  async read(requestUid) {
    const row = getStatements().execute('get_request_exchange', { request_uid: requestUid });
    if (!row) return null;

    const { request, response } = await requestResponseFiles.read(row, { storedIn: 'request', storedRequestUid: requestUid });
    return {
      request,
      response,
      tests: row.tests ? safeParseJSON(row.tests) : null,
      assertions: row.assertions ? safeParseJSON(row.assertions) : null
    };
  }

  saveBody(requestUid, filePath) {
    return requestResponseFiles.saveBody(getStatements().execute('get_request_exchange', { request_uid: requestUid }), filePath);
  }

  // Requests can carry credentials, so the pages freed by deleting them are overwritten.
  sweep() {
    return withSecureDelete(async () => {
      const deleted = getStatements().execute('delete_unreferenced_request_exchanges');
      await requestResponseFiles.remove(deleted);
    });
  }

  // Columns left out stay as they are: update_request_exchange keeps a column its leg doesn't set.
  #update(requestUid, columns) {
    return getStatements().execute('update_request_exchange', { request_uid: requestUid, ...columns, updated_at: Date.now() }).changes > 0;
  }

  // An exchange swept while its files were being written keeps none of them.
  async #updateFiles(requestUid, fileIds, columns) {
    if (this.#update(requestUid, columns)) return true;
    await withSecureDelete(() => requestResponseFiles.remove([fileIds]));
    return false;
  }
}

module.exports = { requestExchanges: new RequestExchanges() };
