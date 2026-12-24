const { likePattern, safeParseJSON } = require('../../utils/common');
const { getStatements } = require('../sqlite');

const withParsedResults = (row) => row && {
  ...row,
  tests: row.tests ? safeParseJSON(row.tests) : null,
  assertions: row.assertions ? safeParseJSON(row.assertions) : null
};

const deleteEntries = (statement, params) => getStatements().execute(statement, params).map((row) => row.requestLogId);

class Entries {
  #remove;
  #statements;

  constructor(remove, statements) {
    this.#remove = remove;
    this.#statements = statements;
  }

  clearWith(deleteEntries) {
    return this.#remove(deleteEntries);
  }

  add({ requestLogId, workspaceUid, collectionUid, itemUid, createdAt }, columns = {}) {
    getStatements().execute(this.#statements.insert, {
      request_log_id: requestLogId,
      workspace_uid: workspaceUid,
      collection_uid: collectionUid,
      item_uid: itemUid,
      created_at: createdAt,
      ...columns
    });
  }

  deleteForWorkspace(workspaceUid) {
    return deleteEntries(this.#statements.deleteForWorkspace, { workspace_uid: workspaceUid });
  }

  deleteAll() {
    return deleteEntries(this.#statements.deleteAll);
  }
}

class TimelineEntries extends Entries {
  constructor(remove) {
    super(remove, { insert: 'insert_timeline_entry', deleteForWorkspace: 'delete_workspace_timeline_entries', deleteAll: 'delete_all_timeline_entries' });
  }

  list({ collectionUid, itemUid, limit, offset }) {
    return getStatements().execute('list_timeline_entries', { collection_uid: collectionUid, item_uid: itemUid, limit, offset });
  }

  get({ collectionUid, itemUid, requestUid }) {
    return getStatements().execute('get_timeline_entry', { collection_uid: collectionUid, item_uid: itemUid, request_uid: requestUid });
  }

  clear(collectionUid, itemUid) {
    return this.clearWith(() => deleteEntries('delete_item_timeline_entries', { collection_uid: collectionUid, item_uid: itemUid }));
  }
}

class NetworkEntries extends Entries {
  constructor(remove) {
    super(remove, { insert: 'insert_network_entry', deleteForWorkspace: 'delete_workspace_network_entries', deleteAll: 'delete_all_network_entries' });
  }

  list({ methods, limit, offset }) {
    return getStatements().execute('list_network_entries', { methods: JSON.stringify(methods), limit, offset });
  }

  get({ methods, requestUid }) {
    return getStatements().execute('get_network_entry', { methods: JSON.stringify(methods), request_uid: requestUid });
  }

  clear() {
    return this.clearWith(() => this.deleteAll());
  }
}

class RunnerEntries extends Entries {
  constructor(remove) {
    super(remove, { insert: 'insert_runner_entry', deleteForWorkspace: 'delete_workspace_runner_entries', deleteAll: 'delete_all_runner_entries' });
  }

  add({ iterationIndex = 0, ...entry }) {
    super.add(entry, { iteration_index: iterationIndex });
  }

  list({ workspaceUid, collectionUid, iterationIndex, limit, offset }) {
    return getStatements()
      .execute('list_runner_entries', { workspace_uid: workspaceUid, collection_uid: collectionUid, iteration_index: iterationIndex, limit, offset })
      .map(withParsedResults);
  }

  get({ workspaceUid, collectionUid, iterationIndex, requestUid }) {
    return withParsedResults(getStatements().execute('get_runner_entry', {
      workspace_uid: workspaceUid,
      collection_uid: collectionUid,
      iteration_index: iterationIndex,
      request_uid: requestUid
    })) ?? null;
  }

  clear(collectionUid) {
    return this.clearWith(() => deleteEntries('delete_collection_runner_entries', { collection_uid: collectionUid }));
  }

  clearAll() {
    return this.clearWith(() => this.deleteAll());
  }
}

const historyFilterParams = ({ search = null, methods = [], protocols = [], statuses = [], collectionUids = [], createdFrom = null, createdTo = null } = {}) => ({
  search: search ? likePattern(search) : null,
  methods: JSON.stringify(methods),
  protocols: JSON.stringify(protocols),
  statuses: JSON.stringify(statuses),
  collection_uids: JSON.stringify(collectionUids),
  created_from: createdFrom,
  created_to: createdTo
});

const NEWEST_HISTORY_CURSOR = { createdAt: Number.MAX_SAFE_INTEGER, entryId: Number.MAX_SAFE_INTEGER };

const withParsedItemPath = (row) => row && {
  ...row,
  itemPath: row.itemPath ? safeParseJSON(row.itemPath) : null
};

class HistoryEntries extends Entries {
  constructor(remove) {
    super(remove, { insert: 'insert_history_entry', deleteForWorkspace: 'delete_workspace_history_entries' });
  }

  add({ itemName, itemPath, ...entry }) {
    super.add(entry, { item_name: itemName ?? null, item_path: itemPath ? JSON.stringify(itemPath) : null });
  }

  list({ workspaceUid, filters, limit, before = NEWEST_HISTORY_CURSOR }) {
    return getStatements()
      .execute('list_history_entries', {
        workspace_uid: workspaceUid,
        ...historyFilterParams(filters),
        before_created_at: before.createdAt,
        before_entry_id: before.entryId,
        limit
      })
      .map(withParsedItemPath);
  }

  listNewer({ workspaceUid, filters, limit, after }) {
    return getStatements()
      .execute('list_newer_history_entries', {
        workspace_uid: workspaceUid,
        ...historyFilterParams(filters),
        after_created_at: after.createdAt,
        after_entry_id: after.entryId,
        limit
      })
      .map(withParsedItemPath)
      .reverse();
  }

  get({ workspaceUid, filters, requestUid }) {
    return withParsedItemPath(getStatements().execute('get_history_entry', { workspace_uid: workspaceUid, ...historyFilterParams(filters), request_uid: requestUid }));
  }

  clear(workspaceUid) {
    return this.clearWith(() => this.deleteForWorkspace(workspaceUid));
  }
}

module.exports = { TimelineEntries, NetworkEntries, RunnerEntries, HistoryEntries, withParsedResults };
