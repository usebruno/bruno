const fs = require('fs');
const path = require('path');

const findWorkspacePath = (startPath) => {
  let currentPath = startPath;
  for (;;) {
    if (fs.existsSync(path.join(currentPath, 'workspace.yml'))) {
      return currentPath;
    }
    if (currentPath === path.dirname(currentPath)) {
      return null;
    }
    currentPath = path.dirname(currentPath);
  }
};

module.exports = { findWorkspacePath };
