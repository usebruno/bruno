import jsyaml from 'js-yaml';
import { callIpc } from 'utils/common/ipc';
import { isValidUrl } from 'utils/url/index';
import { isBrunoCollection } from './bruno-collection';
import { fetchAndValidateApiSpecFromUrl, getFetchErrorMessage } from './common';
import { FILE_PARSE_ERROR, parseFileText } from './file-reader';
import { isInsomniaCollection } from './insomnia-collection';
import { isOpenCollection } from './opencollection';
import { isOpenApiSpec, isSwagger2Spec } from './openapi-collection';
import { isPostmanCollection } from './postman-collection';
import { isWSDLCollection } from './wsdl-collection';
import { isJsonFile } from './spec-text';

const UNSUPPORTED_FORMAT = 'Unsupported collection format';
const WORKSPACE_FILE = 'This is a Bruno workspace file, not a collection. Choose its folder to open the workspace.';
const ZIP_FILE = /\.zip$/i;
const XML_TEXT = /^\s*</;
const XML_PROLOG_ITEM = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi;
const WSDL_ROOT = /^\s*<(?:wsdl:)?definitions[\s/>]/;
const SPEC_FILE = /\.(json|ya?ml)$/i;
const WORKER_PARSE_MIN_LENGTH = 1024 * 1024;
export const HTTP_URL = /^https?:\/\//i;

const isWorkspaceFile = (data) => data?.info?.type === 'workspace';

const isWsdlText = (text) => WSDL_ROOT.test(text.replace(XML_PROLOG_ITEM, ''));

const isOpenCollectionExport = (data) => isOpenCollection(data) && data.bundled !== false && !isWorkspaceFile(data);

const IMPORT_FORMATS = [
  ['openapi', isOpenApiSpec],
  ['wsdl', isWSDLCollection],
  ['postman', isPostmanCollection],
  ['insomnia', isInsomniaCollection],
  ['opencollection', isOpenCollectionExport],
  ['bruno', isBrunoCollection]
];

const detectImportFormat = (data) => IMPORT_FORMATS.find(([, matches]) => matches(data))?.[0];

const unsupportedFormatError = (data) => new Error(isWorkspaceFile(data) ? WORKSPACE_FILE : UNSUPPORTED_FORMAT);

const readImportableText = (filePath) => callIpc('renderer:collection-search:read-importable-file', { path: filePath });

const describeFileOnDisk = (name) => ({ name, type: /\.json$/i.test(name) ? 'application/json' : '' });

const readZip = async (zipFilePath, fileName) => {
  if (await callIpc('renderer:is-bruno-workspace-zip', zipFilePath)) {
    return { type: 'workspace-zip', file: { name: fileName, path: zipFilePath } };
  }
  if (!(await callIpc('renderer:is-bruno-collection-zip', zipFilePath))) {
    throw new Error('The ZIP file is not a valid Bruno collection');
  }
  return { rawData: { zipFilePath, collectionName: fileName.replace(ZIP_FILE, '') }, type: 'bruno-zip' };
};

// Large specs are parsed in a worker; an OpenAPI spec then comes back as a summary and stays in the worker.
const parseText = async (text, file) => {
  if (typeof Worker === 'undefined' || text.length < WORKER_PARSE_MIN_LENGTH || !SPEC_FILE.test(file.name)) {
    return parseFileText(text, file);
  }
  const { parseSpecInWorker } = await import('workers/openapi');
  try {
    const { summary, data } = await parseSpecInWorker(text, isJsonFile(file));
    return summary || data;
  } catch (err) {
    if (err.workerFailed) {
      return parseFileText(text, file);
    }
    throw new Error(FILE_PARSE_ERROR);
  }
};

const parseImportFile = async (text, file, filePath) => {
  const data = await parseText(text, file);
  if (!data) {
    throw new Error('Failed to parse file content');
  }
  const type = detectImportFormat(data);
  if (!type) {
    throw unsupportedFormatError(data);
  }
  if (type === 'openapi') {
    return { rawData: data, type, filePath, rawContent: text };
  }
  return type === 'wsdl' ? { rawData: data, type, filePath } : { rawData: data, type };
};

// An OpenAPI file keeps its text as `specText`, which a large spec, parsed in the worker to a summary, is converted from.
const parseFileForBulkImport = async (text, file, filePath) => {
  const data = await parseText(text, file);
  const type = detectImportFormat(data);
  if (!type) {
    return null;
  }
  if (type !== 'openapi') {
    return { file, data, type, filePath, rawContent: undefined };
  }
  return { file, data, type, filePath, rawContent: isSwagger2Spec(data) ? undefined : text, specText: text };
};

const readSeveralFiles = async (files, readFileForBulkImport) => {
  const results = await Promise.all(files.map(async (file) => {
    try {
      return await readFileForBulkImport(file);
    } catch (error) {
      console.warn(`Failed to process file ${file.name}:`, error);
      return null;
    }
  }));
  const filesData = results.filter(Boolean);
  if (filesData.length === 0) {
    throw new Error('No valid collections found in the selected files');
  }
  const skippedFileNames = files.filter((file, index) => !results[index]).map((file) => file.name);
  return { filesData, type: 'multiple', skippedFileNames };
};

export const readImportFiles = async (files) => {
  const zipFiles = files.filter((file) => ZIP_FILE.test(file.name));
  if (zipFiles.length > 0 && zipFiles.length < files.length) {
    throw new Error('Cannot mix ZIP files with other file types. Please select either a single ZIP file OR collection files (JSON/YAML)');
  }
  if (zipFiles.length > 1) {
    throw new Error('Multiple ZIP files selected. Please select only one ZIP file at a time for import.');
  }
  if (zipFiles.length === 1) {
    return readZip(window.ipcRenderer.getFilePath(zipFiles[0]), zipFiles[0].name);
  }
  if (files.length > 1) {
    return readSeveralFiles(files, async (file) => parseFileForBulkImport(await file.text(), file, window.ipcRenderer.getFilePath(file)));
  }
  const [file] = files;
  return parseImportFile(await file.text(), file, window.ipcRenderer.getFilePath(file));
};

const readImportableFile = async ({ path, name }) => {
  if (ZIP_FILE.test(name)) {
    return readZip(path, name);
  }
  return parseImportFile(await readImportableText(path), describeFileOnDisk(name), path);
};

export const readImportableFiles = (files) => {
  if (files.length === 1) {
    return readImportableFile(files[0]);
  }
  return readSeveralFiles(files, async ({ path, name }) => parseFileForBulkImport(await readImportableText(path), describeFileOnDisk(name), path));
};

const readImportUrl = async (url) => {
  if (/[\r\n]/.test(url) || !isValidUrl(url)) {
    throw new Error('Please enter a valid URL');
  }
  let fetched;
  try {
    fetched = await fetchAndValidateApiSpecFromUrl({ url });
  } catch (error) {
    throw new Error(getFetchErrorMessage(error, url));
  }
  const type = fetched.data !== null && typeof fetched.data === 'object' && detectImportFormat(fetched.data);
  if (!type) {
    throw unsupportedFormatError(fetched.data);
  }
  return { rawData: fetched.data, type, sourceUrl: url, rawContent: fetched.rawContent };
};

const parseRawText = (text) => {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (jsonError) {
    try {
      data = jsyaml.load(text, { schema: jsyaml.JSON_SCHEMA });
    } catch (yamlError) {
      data = null;
    }
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Could not parse the text as JSON or YAML');
  }
  return data;
};

const readRawText = async (text) => {
  if (XML_TEXT.test(text)) {
    if (!isWsdlText(text)) {
      throw new Error(UNSUPPORTED_FORMAT);
    }
    return { rawData: text.trim(), type: 'wsdl' };
  }
  const data = parseRawText(text);
  const type = detectImportFormat(data);
  if (!type) {
    throw unsupportedFormatError(data);
  }
  return { rawData: data, type };
};

export const readImportText = (value) => {
  const text = value.trim();
  return HTTP_URL.test(text) ? readImportUrl(text) : readRawText(value);
};
