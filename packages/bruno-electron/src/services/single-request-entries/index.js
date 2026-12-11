const { getStatements } = require('../sqlite');

// TODO(chirag): This is the pattern for runner_request_entries: its own service adds an entry in the
// caller's transaction that opens the exchange, and the caller runs requestExchanges.sweep after
// changing entries.
// Timeline and network each list a single request through one entry; clearing a view
// lowers only its flag, and an entry goes once no view lists it. Each clear runs two statements, so
// the caller wraps it in a transaction.
class SingleRequestEntries {
  add({ requestUid, workspaceUid, collectionUid, itemUid, createdAt }) {
    getStatements().execute('insert_single_request_entry', {
      request_uid: requestUid,
      workspace_uid: workspaceUid,
      collection_uid: collectionUid,
      item_uid: itemUid,
      created_at: createdAt
    });
  }

  clearTimeline(collectionUid, itemUid) {
    this.#clear('clear_timeline_single_request_entries', { collection_uid: collectionUid, item_uid: itemUid });
  }

  clearNetwork(workspaceUid) {
    this.#clear('clear_network_single_request_entries', { workspace_uid: workspaceUid });
  }

  removeWorkspace(workspaceUid) {
    getStatements().execute('delete_workspace_single_request_entries', { workspace_uid: workspaceUid });
  }

  // Timeline and network list only the current session's requests.
  resetSession() {
    this.#clear('reset_session_single_request_entries');
  }

  #clear(statement, params) {
    getStatements().execute(statement, { ...params, updated_at: Date.now() });
    getStatements().execute('delete_unlisted_single_request_entries');
  }
}

module.exports = { singleRequestEntries: new SingleRequestEntries() };
