const { safeParseJSON, safeStringifyJSON } = require('../../utils/common');
const { getPreferences } = require('../../store/preferences');
const { getStatements, transaction, withSecureDelete } = require('../sqlite');
const parts = require('./parts');
const { TimelineEntries, NetworkEntries, RunnerEntries } = require('./entries');

const PROTOCOLS = {
  'http-request': 'http',
  'graphql-request': 'graphql',
  'grpc-request': 'grpc',
  'ws-request': 'ws'
};

const VIEWS = ['timeline', 'network', 'runner'];

class RequestLogs {
  constructor() {
    const remove = (deleteEntries) => this.#remove(deleteEntries);
    this.timeline = new TimelineEntries(remove);
    this.network = new NetworkEntries(remove);
    this.runner = new RunnerEntries(remove);
  }

  open({ requestUid, itemType, request, views, workspaceUid, collectionUid, itemUid, iterationIndex, createdAt }) {
    const protocol = PROTOCOLS[itemType];
    if (!protocol) throw new Error(`Cannot log a request of type "${itemType}"`);
    const unknownView = views.find((view) => !VIEWS.includes(view));
    if (unknownView) throw new Error(`Cannot list a request log in "${unknownView}"`);

    let opened = false;
    transaction(() => {
      opened = getStatements().execute('insert_request_log', {
        request_uid: requestUid,
        protocol,
        request_method: request.method ?? null,
        request_url: request.url ?? null,
        created_at: createdAt
      }).changes > 0;
      if (!opened) return;
      views.forEach((view) => this[view].add({ requestUid, workspaceUid, collectionUid, itemUid, iterationIndex, createdAt }));
    });
    return opened;
  }

  async storeRequest(requestUid, request) {
    return this.#store(requestUid, async () => [await parts.writeRequest(request), {}]);
  }

  async storeResponse(requestUid, response, { disableParsingResponseJson = false } = {}) {
    return this.#store(requestUid, async () => [
      await parts.writeResponse(response, { disableParsingResponseJson }),
      {
        response_status: response.status ?? null,
        response_status_text: response.statusText ?? (response.error ? 'Error' : null),
        response_size: response.size ?? null,
        round_trip_ms: response.duration ?? null
      }
    ]);
  }

  storeResults(requestUid, { tests, assertions }) {
    return this.#update(requestUid, {
      tests: tests ? safeStringifyJSON(tests) : null,
      assertions: assertions ? safeStringifyJSON(assertions) : null
    });
  }

  async addMessage(requestUid, { direction, data, contentType = null, createdAt }) {
    const body = Buffer.from(data);
    const bodyFileId = await parts.writeEntry(body, contentType);
    try {
      const row = getStatements().execute('insert_request_log_message', {
        request_uid: requestUid,
        direction,
        size: body.length,
        body_file_id: bodyFileId,
        created_at: createdAt
      });
      if (row) return row.sequence;
    } catch (error) {
      await withSecureDelete(() => parts.remove([bodyFileId]));
      throw error;
    }
    await withSecureDelete(() => parts.remove([bodyFileId]));
    return null;
  }

  async listMessages(requestUid, { limit, offset }) {
    const rows = getStatements().execute('list_request_log_messages', { request_uid: requestUid, limit, offset });
    const bodies = await parts.readMany(rows.map((row) => row.bodyFileId));
    return rows.map(({ bodyFileId, ...message }) => ({ ...message, data: bodies.get(bodyFileId) ?? null }));
  }

  async read(requestUid, { maxPreviewSizeMB = getPreferences().response.maxPreviewSizeMB } = {}) {
    const row = getStatements().execute('get_request_log', { request_uid: requestUid });
    if (!row) return null;

    const { request, response } = await parts.read(row, { requestUid, maxPreviewSizeMB });
    return {
      request,
      response,
      tests: row.tests ? safeParseJSON(row.tests) : null,
      assertions: row.assertions ? safeParseJSON(row.assertions) : null
    };
  }

  saveResponseBody(requestUid, filePath) {
    return parts.saveResponseBody(getStatements().execute('get_request_log', { request_uid: requestUid }), filePath);
  }

  removeWorkspace(workspaceUid) {
    return this.#remove(() => VIEWS.flatMap((view) => this[view].deleteForWorkspace(workspaceUid)));
  }

  resetSession() {
    return this.#remove(() => VIEWS.flatMap((view) => this[view].deleteAll()));
  }

  #remove(deleteEntries) {
    return withSecureDelete(async () => {
      let fileIds = [];
      transaction(() => {
        const requestUids = JSON.stringify([...new Set(deleteEntries())]);
        const messages = getStatements().execute('delete_unreferenced_request_log_messages', { request_uids: requestUids });
        const logs = getStatements().execute('delete_unreferenced_request_logs', { request_uids: requestUids });
        fileIds = [...messages.map((message) => message.bodyFileId), ...logs.flatMap(parts.fileIdsOf)];
      });
      await parts.remove(fileIds);
    });
  }

  async #store(requestUid, writeParts) {
    let fileIds = {};
    let stored = false;
    try {
      const [writtenIds, columns] = await writeParts();
      fileIds = writtenIds;
      stored = this.#update(requestUid, { ...fileIds, ...columns });
    } catch (error) {
      console.error('[request-logs] failed to store a request log', requestUid, error);
    }
    if (!stored) {
      await withSecureDelete(() => parts.remove(Object.values(fileIds))).catch((error) => {
        console.error('[request-logs] failed to remove the files of an unstored request log', requestUid, error);
      });
    }
    return stored;
  }

  #update(requestUid, columns) {
    return getStatements().execute('update_request_log', { request_uid: requestUid, ...columns, updated_at: Date.now() }).changes > 0;
  }
}

module.exports = { requestLogs: new RequestLogs() };
