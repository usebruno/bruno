const fs = require('fs');
const path = require('path');

const findWorkspacePath = (startPath) => {
  let currentPath = startPath;
  while (currentPath !== path.dirname(currentPath)) {
    const workspaceYmlPath = path.join(currentPath, 'workspace.yml');
    if (fs.existsSync(workspaceYmlPath)) {
      return currentPath;
    }
    currentPath = path.dirname(currentPath);
  }
  return null;
};

module.exports = { findWorkspacePath };
