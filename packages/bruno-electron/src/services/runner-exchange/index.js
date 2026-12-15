const { getStatements, withSecureDelete } = require('../sqlite');
const { requestResponseFiles } = require('../request-response-files');

class RunnerExchanges {
  async store({ requestUid, eventData, requestSent = null, responseReceived = null, disableParsingResponseJson = false }) {
    try {
      const { requestFileId, responseFileId, bodyFileId } = await requestResponseFiles.write({
        request: requestSent,
        response: responseReceived,
        disableParsingResponseJson
      });
      getStatements().execute('upsert_runner_response', {
        request_uid: requestUid,
        collection_uid: eventData.collectionUid,
        iteration_index: eventData.iterationIndex ?? 0,
        request_file_id: requestFileId,
        response_file_id: responseFileId,
        body_file_id: bodyFileId
      });
      return true;
    } catch (error) {
      console.error('[runner] failed to store exchange', requestUid, error);
      return false;
    }
  }

  async read(requestUid, maxPreviewSizeMB) {
    const row = getStatements().execute('get_runner_response', { request_uid: requestUid });
    if (!row) return null;
    const { request, response } = await requestResponseFiles.read(row, { storedIn: 'runner', storedRequestUid: requestUid, maxPreviewSizeMB });
    return { requestSent: request, responseReceived: response };
  }

  saveBody(requestUid, filePath) {
    return requestResponseFiles.saveBody(getStatements().execute('get_runner_response', { request_uid: requestUid }), filePath);
  }

  clearForCollection(collectionUid) {
    return this.#clear('list_runner_response_files_for_collection', 'delete_runner_responses_for_collection', { collection_uid: collectionUid });
  }

  clearAll() {
    return this.#clear('list_runner_response_files', 'delete_runner_responses');
  }

  #clear(listStatement, deleteStatement, params) {
    return withSecureDelete(async () => {
      const rows = getStatements().execute(listStatement, params);
      getStatements().execute(deleteStatement, params);
      await requestResponseFiles.remove(rows);
    });
  }
}

module.exports = { runnerExchanges: new RunnerExchanges() };
