const { describe, it, expect, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { findWorkspacePath } = require('../../src/utils/workspace');

describe('findWorkspacePath', () => {
  const root = path.parse(process.cwd()).root;
  const nested = path.join(root, 'projects', 'api', 'collections');

  const withWorkspaceAt = (workspaceDir) => {
    jest.spyOn(fs, 'existsSync').mockImplementation((target) => target === path.join(workspaceDir, 'workspace.yml'));
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('finds the nearest folder above the start that has a workspace.yml', () => {
    withWorkspaceAt(path.join(root, 'projects'));
    expect(findWorkspacePath(nested)).toBe(path.join(root, 'projects'));
  });

  it('finds a workspace at the filesystem root', () => {
    withWorkspaceAt(root);
    expect(findWorkspacePath(nested)).toBe(root);
    expect(findWorkspacePath(root)).toBe(root);
  });

  it('returns null when no folder up to the root has a workspace.yml', () => {
    withWorkspaceAt(path.join(root, 'elsewhere'));
    expect(findWorkspacePath(nested)).toBeNull();
  });
});
