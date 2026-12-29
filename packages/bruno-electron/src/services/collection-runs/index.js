const { getStatements, getFiles, withSecureDelete } = require('../sqlite');
const { requestLogs } = require('../request-logs');

class CollectionRuns {
  removeWorkspace(workspaceUid) {
    return withSecureDelete(async () => {
      let dataFileIds = [];
      await requestLogs.runner.clearWith(() => {
        const requestLogIds = requestLogs.runner.deleteForWorkspace(workspaceUid);
        const runs = getStatements().execute('delete_workspace_runs', { workspace_uid: workspaceUid });
        dataFileIds = runs.map((run) => run.dataFileId).filter(Boolean);
        return requestLogIds;
      });
      await Promise.all(dataFileIds.map((id) => getFiles().remove(id)));
    });
  }
}

module.exports = { collectionRuns: new CollectionRuns() };
