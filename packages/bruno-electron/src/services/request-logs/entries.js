const { safeParseJSON } = require('../../utils/common');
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

  countByMethod() {
    return Object.fromEntries(getStatements().execute('count_network_entries_by_method').map(({ method, count }) => [method, Number(count)]));
  }

  clear() {
    return this.clearWith(() => this.deleteAll());
  }
}

class RunnerEntries extends Entries {
  constructor(remove) {
    super(remove, { insert: 'insert_runner_entry', deleteForWorkspace: 'delete_workspace_runner_entries', deleteAll: 'delete_unsaved_runner_entries' });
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

module.exports = { TimelineEntries, NetworkEntries, RunnerEntries, withParsedResults };
