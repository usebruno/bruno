const { safeParseJSON, safeStringifyJSON } = require('../../utils/common');
const { getPreferences } = require('../../store/preferences');
const { getStatements, transaction, withSecureDelete } = require('../sqlite');
const parts = require('./parts');
const { TimelineEntries, NetworkEntries, RunnerEntries, HistoryEntries, withParsedResults } = require('./entries');

const PROTOCOLS = {
  'http-request': 'http',
  'graphql-request': 'graphql',
  'grpc-request': 'grpc',
  'ws-request': 'ws'
};

const SESSION_VIEWS = ['timeline', 'network', 'runner'];
const VIEWS = [...SESSION_VIEWS, 'history'];

const environmentSnapshot = (environment) => {
  if (!environment) return null;
  return JSON.stringify({ uid: environment.uid ?? null, name: environment.name ?? null, color: environment.color ?? null });
};

class RequestLogs {
  constructor() {
    const remove = (deleteEntries) => this.#remove(deleteEntries);
    this.timeline = new TimelineEntries(remove);
    this.network = new NetworkEntries(remove);
    this.runner = new RunnerEntries(remove);
    this.history = new HistoryEntries(remove);
  }

  open({ requestUid, itemType, request, views, workspaceUid, collectionUid, itemUid, itemName, itemPath, iterationIndex, collectionEnvironment, globalEnvironment, createdAt }) {
    const protocol = PROTOCOLS[itemType];
    if (!protocol) throw new Error(`Cannot log a request of type "${itemType}"`);
    const unknownView = views.find((view) => !VIEWS.includes(view));
    if (unknownView) throw new Error(`Cannot list a request log in "${unknownView}"`);

    let opened = false;
    transaction(() => {
      const log = getStatements().execute('insert_request_log', {
        request_uid: requestUid,
        protocol,
        request_method: request.method ?? null,
        request_url: request.url ?? null,
        collection_environment: environmentSnapshot(collectionEnvironment),
        global_environment: environmentSnapshot(globalEnvironment),
        created_at: createdAt
      });
      if (!log) return;
      opened = true;
      views.forEach((view) => this[view].add({ requestLogId: log.id, workspaceUid, collectionUid, itemUid, itemName, itemPath, iterationIndex, createdAt }));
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
    try {
      return this.#update(requestUid, {
        tests: tests ? safeStringifyJSON(tests) : null,
        assertions: assertions ? safeStringifyJSON(assertions) : null
      });
    } catch (error) {
      console.error('[request-logs] failed to store the results of a request log', requestUid, error);
      return false;
    }
  }

  async read(requestUid, { maxPreviewSizeMB = getPreferences().response.maxPreviewSizeMB } = {}) {
    const row = getStatements().execute('get_request_log', { request_uid: requestUid });
    if (!row) return null;

    const { request, response } = await parts.read(row, { requestUid, maxPreviewSizeMB });
    const { tests, assertions } = withParsedResults(row);
    return {
      request,
      response,
      tests,
      assertions,
      collectionEnvironment: row.collectionEnvironment ? safeParseJSON(row.collectionEnvironment) : null,
      globalEnvironment: row.globalEnvironment ? safeParseJSON(row.globalEnvironment) : null
    };
  }

  readSummary(requestUid) {
    return withParsedResults(getStatements().execute('get_request_log_summary', { request_uid: requestUid })) ?? null;
  }

  saveResponseBody(requestUid, filePath) {
    return parts.saveResponseBody(getStatements().execute('get_request_log', { request_uid: requestUid }), filePath);
  }

  removeWorkspace(workspaceUid) {
    return this.#remove(() => VIEWS.flatMap((view) => this[view].deleteForWorkspace(workspaceUid)));
  }

  resetSession() {
    return this.#remove(() => SESSION_VIEWS.flatMap((view) => this[view].deleteAll()));
  }

  #remove(deleteEntries) {
    return withSecureDelete(async () => {
      let fileIds = [];
      transaction(() => {
        const requestLogIds = JSON.stringify([...new Set(deleteEntries())]);
        const logs = getStatements().execute('delete_unreferenced_request_logs', { request_log_ids: requestLogIds });
        fileIds = logs.flatMap(parts.fileIdsOf);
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
