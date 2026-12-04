const { dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { listMockServers } = require('@usebruno/mock-server');
const { getWorkspaceApiSpecs, validateWorkspacePath } = require('../../utils/workspace-config');
const { parseAndValidateApiSpec } = require('../../utils/apiSpecs');
const { validateApiSpec } = require('../../app/apiSpecs');
const { normalizeAndResolvePath } = require('../../utils/filesystem');

// Spec files picked through the mock server's own file dialog in this session. They are
// linked to a mock server without being added to the workspace's API specs.
const browsedSpecPaths = new Set();

const browseMockServerSpec = async (win) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'OpenAPI Spec', extensions: ['yaml', 'yml', 'json'] }]
  });

  if (canceled || !filePaths?.[0]) {
    return null;
  }

  const specPath = normalizeAndResolvePath(filePaths[0]);
  validateApiSpec(specPath);
  browsedSpecPaths.add(specPath);
  return specPath;
};

const isLinkedToMockServer = ({ workspacePath, mockServerUid }, resolvedPath) => {
  if (!mockServerUid) {
    return false;
  }

  const instance = listMockServers(workspacePath).find((server) => server.uid === mockServerUid);
  return Boolean(instance?.specPath) && path.resolve(instance.specPath) === resolvedPath;
};

const isLinkedToAnyMockServer = (workspacePath, resolvedPath) => listMockServers(workspacePath)
  .some((server) => Boolean(server.specPath) && path.resolve(server.specPath) === resolvedPath);

const isWorkspaceSpec = (workspacePath, resolvedPath) => getWorkspaceApiSpecs(workspacePath)
  .some((spec) => spec.path && path.resolve(spec.path) === resolvedPath);

// A saved spec link authorises readMockServerSpec to read that file later, so a mock server
// may only link a file the user chose: a workspace API spec, a file picked in the dialog
// above, or one a mock server in this workspace already links to (an unchanged link or a clone).
const assertSpecSourceLinkable = (workspacePath, instance) => {
  if (instance?.sourceType !== 'spec' || !instance.specPath) {
    return;
  }

  const resolvedPath = path.resolve(instance.specPath);
  const isLinkable = browsedSpecPaths.has(resolvedPath)
    || isWorkspaceSpec(workspacePath, resolvedPath)
    || isLinkedToAnyMockServer(workspacePath, resolvedPath);

  if (!isLinkable) {
    throw new Error('This API spec was not selected for the mock server. Select the file again and retry.');
  }
};

// The renderer names the file to read, so only paths the user chose are honoured: a
// workspace API spec, a file picked in the dialog above, or the spec the mock server
// already links to on disk. Anything else would let the renderer read arbitrary files.
const readMockServerSpec = (location, specPath) => {
  if (!specPath) {
    throw new Error('API spec path is required.');
  }

  validateWorkspacePath(location.workspacePath);

  const resolvedPath = path.resolve(specPath);
  const isReadable = browsedSpecPaths.has(resolvedPath)
    || isWorkspaceSpec(location.workspacePath, resolvedPath)
    || isLinkedToMockServer(location, resolvedPath);

  if (!isReadable) {
    throw new Error('This API spec is not linked to the mock server. Select the file again and retry.');
  }

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`File does not exist at "${specPath}". Please check the selected file and retry.`);
  }

  return parseAndValidateApiSpec(fs.readFileSync(resolvedPath, 'utf8'));
};

module.exports = {
  assertSpecSourceLinkable,
  browseMockServerSpec,
  readMockServerSpec
};
