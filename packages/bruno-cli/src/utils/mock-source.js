const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { collectCollectionExamples } = require('@usebruno/common').utils;
const { buildMockResponsesFromSpec, parseAndValidateApiSpec } = require('@usebruno/mock-server');
const { createCollectionJsonFromPathname, getCollectionFormat } = require('./collection');
const { createMockCommandError } = require('./mock');
const { EXIT_STATUS } = require('../constants');

const MAX_PARENT_STEPS_FOR_RELATIVE_SPEC_PATH = 2;

const posixifyPath = (filePath) => filePath.replace(/\\/g, '/');

const pathKey = (filePath) => (process.platform === 'win32' ? filePath.toLowerCase() : filePath);

const assertFileExists = (filePath, label) => {
  if (!fs.existsSync(filePath)) {
    throw createMockCommandError(`${label} not found: ${filePath}`, EXIT_STATUS.ERROR_FILE_NOT_FOUND);
  }
};

const readCollectionExamples = (collectionPathOption) => {
  const collectionPath = path.resolve(collectionPathOption);
  assertFileExists(collectionPath, 'Collection');

  if (!getCollectionFormat(collectionPath)) {
    throw createMockCommandError(`Not a Bruno collection: ${collectionPath}`, EXIT_STATUS.ERROR_NOT_IN_COLLECTION);
  }

  const collection = createCollectionJsonFromPathname(collectionPath);
  return { collectionPath, exampleEntries: collectCollectionExamples(collection) };
};

const readSpecResponses = (specPathOption) => {
  const specPath = path.resolve(specPathOption);
  assertFileExists(specPath, 'API spec');

  let spec;
  try {
    spec = parseAndValidateApiSpec(fs.readFileSync(specPath, 'utf8'));
  } catch (error) {
    throw createMockCommandError(`Invalid API spec ${specPath}: ${error.message}`, EXIT_STATUS.ERROR_INVALID_FILE);
  }

  return { specPath, spec, responses: buildMockResponsesFromSpec(spec, { generateFromSchema: true }) };
};

const toWorkspaceSpecPath = (workspacePath, specPath) => {
  const relativePath = path.relative(workspacePath, specPath);
  const parentSteps = relativePath.split(path.sep).filter((segment) => segment === '..').length;
  return posixifyPath(parentSteps > MAX_PARENT_STEPS_FOR_RELATIVE_SPEC_PATH ? specPath : relativePath);
};

const isSameWorkspaceEntry = (workspacePath, entry, filePath) => {
  if (!entry?.path) {
    return false;
  }

  const entryPath = posixifyPath(String(entry.path));
  const absoluteEntryPath = path.isAbsolute(entryPath) ? entryPath : path.resolve(workspacePath, entryPath);
  return pathKey(path.normalize(absoluteEntryPath)) === pathKey(path.normalize(filePath));
};

const getSpecDisplayName = (spec, specPath) => {
  const title = typeof spec?.info?.title === 'string' ? spec.info.title.trim() : '';
  return title || path.basename(specPath, path.extname(specPath));
};

const getWorkspaceFilePath = (workspacePath) => path.join(workspacePath, 'workspace.yml');

const readWorkspaceConfig = (workspacePath) => yaml.load(fs.readFileSync(getWorkspaceFilePath(workspacePath), 'utf8')) || {};

const isWorkspaceCollection = (workspacePath, collectionPath) => {
  const { collections } = readWorkspaceConfig(workspacePath);
  return Array.isArray(collections) && collections.some((entry) => isSameWorkspaceEntry(workspacePath, entry, collectionPath));
};

const registerWorkspaceSpec = (workspacePath, specPath, spec) => {
  const config = readWorkspaceConfig(workspacePath);
  const specs = Array.isArray(config.specs) ? config.specs : [];

  if (specs.some((entry) => isSameWorkspaceEntry(workspacePath, entry, specPath))) {
    return null;
  }

  const entry = { name: getSpecDisplayName(spec, specPath), path: toWorkspaceSpecPath(workspacePath, specPath) };
  config.specs = [...specs, entry];
  fs.writeFileSync(getWorkspaceFilePath(workspacePath), yaml.dump(config, { lineWidth: -1, noRefs: true }), 'utf8');
  return entry;
};

const isInsideDirectory = (directory, filePath) => {
  const relativePath = path.relative(directory, filePath);
  return Boolean(relativePath) && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
};

module.exports = {
  isInsideDirectory,
  isWorkspaceCollection,
  readCollectionExamples,
  readSpecResponses,
  registerWorkspaceSpec
};
