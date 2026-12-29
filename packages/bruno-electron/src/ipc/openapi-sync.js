const _ = require('lodash');
const isPlainObject = require('lodash/isPlainObject');
const fs = require('fs');
const fsExtra = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const { ipcMain, app } = require('electron');
const {
  parseRequest,
  stringifyRequestViaWorker,
  parseCollection,
  stringifyCollection,
  stringifyFolder
} = require('@usebruno/filestore');
const { openApiToBruno } = require('@usebruno/converters');
const { AUTH_PLACEMENTS, REQUEST_NAME_SOURCES, normalizeLineEndings } = require('@usebruno/common');
const { resolveEnvironmentInheritance, buildQueryString, parseQueryParams, getFilenameWithFormat } = require('@usebruno/common/utils');
const { writeFile, writeFileUnique, sanitizeName, getCollectionFormat, posixifyPath } = require('../utils/filesystem');
const { derefSpecObject, declaredSchemaNode, declaresKey, declaredKeysOf, declaredChild, declaredItems, declaresOnlyScalars, declaresTypeOf, keyLeavesShapeOpen, itemsLeaveShapeOpen, otherAlternativeKeys, noAlternativeAllows, missingDiscriminatorOf } = require('../utils/openapi-schema');
const { COLLECTION_ROOT_BASENAMES, FOLDER_ROOT_BASENAMES } = require('../utils/mount');

const RESERVED_FOLDER_NAMES = ['node_modules', '.git', 'environments', 'mocks'];
const { getEnvVars } = require('../utils/collection');
const { getProcessEnvVars } = require('../store/process-env');
const { getCertsAndProxyConfig } = require('./network/cert-utils');
const { makeAxiosInstance } = require('./network/axios-instance');
const { isSourceApproved, forgetSource } = require('../services/openapi-sync-sources');
const jsyaml = require('js-yaml');

/**
 * Detect if a string content is YAML (not JSON).
 * Attempts JSON.parse first for a definitive check rather than relying on heuristics.
 */
const isYamlContent = (content) => {
  if (!content || typeof content !== 'string') return false;
  try {
    JSON.parse(content);
    return false; // Valid JSON — not YAML
  } catch {
    // Not JSON — verify it's actually parseable as YAML and produces an object
    try {
      const result = jsyaml.load(content);
      return result && typeof result === 'object';
    } catch {
      return false;
    }
  }
};

/**
 * Pretty-print JSON content for readable diffs. YAML content is returned as-is.
 */
const prettyPrintSpec = (content) => {
  if (!content) return '';
  try {
    const parsed = JSON.parse(content);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return content;
  }
};

/**
 * Generate an MD5 hash of a parsed OpenAPI spec for quick change detection.
 */
const generateSpecHash = (spec) => {
  if (!spec) return null;
  return crypto.createHash('md5').update(JSON.stringify(spec)).digest('hex');
};

/**
 * Validate that a target path is inside the collection directory.
 * Prevents path traversal attacks via ../../ in user-supplied paths.
 */
const isPathInsideCollection = (targetPath, collectionPath) => {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedCollection = path.resolve(collectionPath);
  return resolvedTarget.startsWith(resolvedCollection + path.sep) || resolvedTarget === resolvedCollection;
};

/**
 * Validate that a URL uses http or https scheme only.
 */
const isValidHttpUrl = (urlString) => {
  try {
    const url = new URL(urlString);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const isLocalFilePath = (str) => !isValidHttpUrl(str) && typeof str === 'string' && str.length > 0;

const resolveSourceUrl = (collectionPath, sourceUrl) => {
  if (!sourceUrl || isValidHttpUrl(sourceUrl)) return sourceUrl;
  return path.resolve(collectionPath, sourceUrl);
};

const assertAllowedValue = (config, key, allowedValues) => {
  if (key in config && !allowedValues.includes(config[key])) {
    throw new Error(`${key} must be one of: ${allowedValues.join(', ')}`);
  }
};

/**
 * Get the directory where OpenAPI spec files are stored in AppData.
 */
const getSpecsDir = () => path.join(app.getPath('userData'), 'specs');

/**
 * Load the spec metadata file from AppData.
 * Returns an object mapping collectionPath → array of { filename, sourceUrl } entries.
 */
const loadSpecMetadata = () => {
  const metadataPath = path.join(getSpecsDir(), 'metadata.json');
  try {
    if (fs.existsSync(metadataPath)) {
      return JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    }
  } catch {
    // ignore parse errors, return empty
  }
  return {};
};

/**
 * Save the spec metadata file to AppData.
 */
const saveSpecMetadata = (metadata) => {
  const specsDir = getSpecsDir();
  fsExtra.ensureDirSync(specsDir);
  const metadataPath = path.join(specsDir, 'metadata.json');
  const tmpPath = metadataPath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(metadata, null, 2), 'utf8');
  fs.renameSync(tmpPath, metadataPath);
};

/**
 * Get all spec entries for a collection.
 */
const getSpecEntriesForCollection = (collectionPath) => {
  return loadSpecMetadata()[collectionPath] || [];
};

/**
 * Get the spec entry for a specific sourceUrl within a collection.
 */
const getSpecEntryForUrl = (collectionPath) => {
  return getSpecEntriesForCollection(collectionPath)[0] || null;
};

/**
 * Parse a spec string (JSON or YAML) into an object.
 */
const parseSpec = (content) => {
  try {
    return JSON.parse(content);
  } catch {
    return jsyaml.load(content);
  }
};

/**
 * Validate that a parsed spec object is a valid OpenAPI 3.x document.
 * Swagger 2.0 is not supported — the converter only handles OpenAPI 3.x.
 * The spec picker in bruno-app (getOpenApiSpecError in OpenAPISyncTab/SpecSourcePicker/utils.js)
 * checks the same rules and a few stricter ones. Keep the two in sync.
 */
const isValidOpenApiSpec = (spec) => {
  if (!spec || typeof spec !== 'object') return false;
  if (spec.swagger) return false;
  if (spec.openapi && typeof spec.openapi === 'string' && spec.openapi.startsWith('3.')) {
    return spec.paths && typeof spec.paths === 'object';
  }
  return false;
};

/**
 * Fetch OpenAPI spec content from a remote URL or local file path.
 * Handles proxy/cert resolution for remote URLs.
 * Returns { content, spec } on success, or { error, errorCode? } on failure.
 */
const fetchSpecFromSource = async ({ collectionUid, collectionPath, sourceUrl: rawSourceUrl, environmentContext = {} }) => {
  // Trimmed like the approval key, so the approved source is the one that gets read.
  const sourceUrl = typeof rawSourceUrl === 'string' ? rawSourceUrl.trim() : rawSourceUrl;
  const { activeEnvironmentUid, environments = [], runtimeVariables = {}, globalEnvironmentVariables = {} } = environmentContext;

  if (!isValidHttpUrl(sourceUrl) && !isLocalFilePath(sourceUrl)) {
    return { error: 'Invalid source: only http/https URLs and local file paths are allowed' };
  }

  if (!collectionPath || !isSourceApproved(sourceApprovalArgs(collectionPath, sourceUrl))) {
    return {
      error: 'This sync source isn’t approved on this computer yet. Review it in the OpenAPI Sync tab.',
      errorCode: 'SOURCE_NOT_APPROVED'
    };
  }

  let content;

  if (isLocalFilePath(sourceUrl)) {
    const resolvedPath = collectionPath ? path.resolve(collectionPath, sourceUrl) : sourceUrl;
    if (!fs.existsSync(resolvedPath)) {
      return { error: `Spec file not found at: ${sourceUrl}`, errorCode: 'SOURCE_FILE_NOT_FOUND' };
    }
    content = fs.readFileSync(resolvedPath, 'utf8');
  } else {
    const cacheBustUrl = sourceUrl.includes('?')
      ? `${sourceUrl}&_=${Date.now()}`
      : `${sourceUrl}?_=${Date.now()}`;

    const environment = resolveEnvironmentInheritance({
      environments,
      targetEnvironment: _.find(environments, (e) => e.uid === activeEnvironmentUid)
    });
    const envVars = getEnvVars(environment);
    const processEnvVars = getProcessEnvVars(collectionUid);
    const { proxyMode, proxyConfig, httpsAgentRequestFields, interpolationOptions } = await getCertsAndProxyConfig({
      collectionUid,
      collection: { promptVariables: {} },
      request: {},
      envVars,
      runtimeVariables,
      processEnvVars,
      collectionPath,
      globalEnvironmentVariables
    });
    const axiosInstance = makeAxiosInstance({ proxyMode, proxyConfig, httpsAgentRequestFields, interpolationOptions });

    try {
      const response = await axiosInstance.get(cacheBustUrl, {
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        },
        timeout: 30000,
        transformResponse: [(data) => data]
      });
      content = response.data;
    } catch (fetchErr) {
      if (fetchErr.response) {
        return { error: `Failed to fetch spec: ${fetchErr.response.status} ${fetchErr.response.statusText}` };
      }
      const reason = fetchErr.code || fetchErr.cause?.code || fetchErr.name || 'unknown';
      return { error: `Could not reach ${sourceUrl} (${reason})` };
    }
  }

  const spec = parseSpec(content);
  return { content, spec };
};

/**
 * Normalize a Bruno request URL down to a comparable path.
 * Strips template variables ({{baseUrl}}), protocol/host, query params,
 * converts {param} to :param, collapses slashes, removes trailing slash.
 */
const normalizeUrlPath = (urlStr) => {
  if (!urlStr) return '';
  return urlStr
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/\?.*$/, '')
    .replace(/{([^}]+)}/g, ':$1')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');
};

/**
 * Load bruno config from disk. Returns { format, brunoConfig, collectionRoot }.
 * collectionRoot is only set for yml format collections.
 */
const loadBrunoConfig = (collectionPath) => {
  const format = getCollectionFormat(collectionPath);
  let brunoConfig;
  let collectionRoot;

  if (format === 'yml') {
    const configFilePath = path.join(collectionPath, 'opencollection.yml');
    if (!fs.existsSync(configFilePath)) {
      throw new Error('opencollection.yml not found');
    }
    const content = fs.readFileSync(configFilePath, 'utf8');
    const parsed = parseCollection(content, { format });
    brunoConfig = parsed.brunoConfig;
    collectionRoot = parsed.collectionRoot;
  } else {
    const brunoJsonPath = path.join(collectionPath, 'bruno.json');
    if (!fs.existsSync(brunoJsonPath)) {
      throw new Error('bruno.json not found');
    }
    brunoConfig = JSON.parse(fs.readFileSync(brunoJsonPath, 'utf8'));
  }

  // Resolve relative openapi sourceUrls to absolute so all callers get consistent paths
  if (Array.isArray(brunoConfig?.openapi)) {
    brunoConfig.openapi = brunoConfig.openapi.map((entry) => ({
      ...entry,
      sourceUrl: resolveSourceUrl(collectionPath, entry.sourceUrl)
    }));
  }

  return { format, brunoConfig, collectionRoot };
};

const toSourceKey = (collectionPath, sourceUrl) =>
  (typeof sourceUrl === 'string' && sourceUrl.trim() ? resolveSourceUrl(collectionPath, sourceUrl.trim()) : null);

// The sync config and last synced source feed the one-time migration of sources synced here before.
// Without a sourceUrl, the source is the one the collection file points at.
const sourceApprovalArgs = (collectionPath, sourceUrl) => {
  let syncConfig = null;
  try {
    syncConfig = loadBrunoConfig(collectionPath).brunoConfig?.openapi?.[0] || null;
  } catch {
    syncConfig = null;
  }
  return {
    collectionPath,
    sourceKey: toSourceKey(collectionPath, sourceUrl === undefined ? syncConfig?.sourceUrl : sourceUrl),
    syncConfig,
    syncedSourceKey: getSpecEntryForUrl(collectionPath)?.sourceUrl
  };
};

/**
 * Save bruno config to disk (bruno.json or opencollection.yml).
 */
const saveBrunoConfig = async (collectionPath, format, brunoConfig, collectionRoot) => {
  // Convert absolute openapi sourceUrls back to collection-relative for git-shareability
  const configToSave = { ...brunoConfig };
  if (Array.isArray(configToSave?.openapi)) {
    configToSave.openapi = configToSave.openapi.map((entry) => ({
      ...entry,
      sourceUrl: (entry.sourceUrl && !isValidHttpUrl(entry.sourceUrl))
        ? posixifyPath(path.relative(collectionPath, entry.sourceUrl))
        : entry.sourceUrl
    }));
  }

  if (format === 'yml') {
    const content = await stringifyCollection(collectionRoot, configToSave, { format });
    await writeFile(path.join(collectionPath, 'opencollection.yml'), content);
  } else {
    const brunoJsonPath = path.join(collectionPath, 'bruno.json');
    await writeFile(brunoJsonPath, JSON.stringify(configToSave, null, 2));
  }
};

/**
 * Find a spec item in a Bruno collection tree by HTTP method and path.
 * Returns { item, folderName } or null.
 */
const findItemInCollection = (items, method, targetPath, currentFolderName = null) => {
  const normalizedTarget = normalizeUrlPath(targetPath);
  for (const item of items) {
    if (item.type === 'folder' && item.items) {
      const found = findItemInCollection(item.items, method, targetPath, item.name);
      if (found) return found;
    }
    if (item.request?.method?.toLowerCase() === method.toLowerCase()) {
      if (normalizeUrlPath(item.request.url) === normalizedTarget) {
        return { item, folderName: currentFolderName };
      }
    }
  }
  return null;
};

const isFolderOrCollectionFile = (file, dirPath, collectionPath) => FOLDER_ROOT_BASENAMES.has(file) || (dirPath === collectionPath && COLLECTION_ROOT_BASENAMES.has(file));

/**
 * Find an existing request file on disk by HTTP method and normalized path.
 * Scans .bru/.yml files in the collection directory recursively.
 * Returns { filePath, request, content, fileFormat } or null.
 */
const findRequestFileOnDisk = (dirPath, method, urlPath, collectionPath = dirPath) => {
  if (!fs.existsSync(dirPath)) return null;
  const files = fs.readdirSync(dirPath);
  for (const file of files) {
    const filePath = path.join(dirPath, file);
    const stats = fs.statSync(filePath);
    if (stats.isDirectory() && !RESERVED_FOLDER_NAMES.includes(file)) {
      const found = findRequestFileOnDisk(filePath, method, urlPath, collectionPath);
      if (found) return found;
    } else if (file.endsWith('.bru') || file.endsWith('.yml') || file.endsWith('.yaml')) {
      if (isFolderOrCollectionFile(file, dirPath, collectionPath)) continue;
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        const fileFormat = file.endsWith('.yml') || file.endsWith('.yaml') ? 'yml' : 'bru';
        const request = parseRequest(content, { format: fileFormat });
        if (request?.request) {
          const reqMethod = request.request.method?.toUpperCase();
          const reqPath = normalizeUrlPath(request.request.url);
          if (reqMethod === method && reqPath === urlPath) {
            return { filePath, request, content, fileFormat };
          }
        }
      } catch (err) {
        // Skip files that can't be parsed
      }
    }
  }
  return null;
};

const readCollectionRequestFile = (collectionPath, pathname) => {
  if (!isPathInsideCollection(pathname, collectionPath)) return null;
  const format = pathname.endsWith('.yml') || pathname.endsWith('.yaml') ? 'yml' : 'bru';
  return { format, request: parseRequest(fs.readFileSync(pathname, 'utf8'), { format }) };
};

/**
 * Save an OpenAPI spec file to AppData specs directory.
 * - Detects format (JSON/YAML) from the content and uses the correct file extension.
 * - Reuses an existing UUID filename if one exists for this sourceUrl, otherwise creates a new one.
 * - Updates metadata.json with the filename → sourceUrl mapping.
 *
 * @param {Object} params
 * @param {string} params.collectionPath - Path to the collection directory.
 * @param {string} params.content - The spec content string to save (JSON or YAML).
 * @param {string} params.sourceUrl - The source URL identifying which spec entry to update.
 */
const saveOpenApiSpecFile = async ({ collectionPath, content, sourceUrl }) => {
  const specsDir = getSpecsDir();
  await fsExtra.ensureDir(specsDir);

  const resolvedUrl = resolveSourceUrl(collectionPath, sourceUrl);
  const meta = loadSpecMetadata();
  const existingEntry = (meta[collectionPath] || [])[0];

  let filename;
  if (existingEntry) {
    // Reuse existing UUID filename
    filename = existingEntry.filename;
  } else {
    // Generate a new UUID filename based on content type
    const ext = isYamlContent(content) ? 'yaml' : 'json';
    filename = `${crypto.randomUUID()}.${ext}`;
  }

  // Always replace with a single entry (one spec per collection for now)
  meta[collectionPath] = [{ filename, sourceUrl: resolvedUrl }];
  saveSpecMetadata(meta);

  await writeFile(path.join(specsDir, filename), content);
};

/**
 * Save an OpenAPI spec file and update sync metadata (lastSyncDate, specHash) in brunoConfig.
 * Shared by both the IPC handler (connect flow) and the import flow. Returns the metadata it saved.
 */
const saveSpecAndUpdateMetadata = async ({ collectionPath, specContent }) => {
  const { format, brunoConfig, collectionRoot } = loadBrunoConfig(collectionPath);
  const sourceUrl = brunoConfig?.openapi?.[0]?.sourceUrl;

  await saveOpenApiSpecFile({ collectionPath, content: specContent, sourceUrl });

  let parsedSpec;
  try {
    parsedSpec = JSON.parse(specContent);
  } catch {
    parsedSpec = jsyaml.load(specContent);
  }

  const specHash = generateSpecHash(parsedSpec);
  const lastSyncDate = new Date().toISOString();
  if (brunoConfig.openapi?.[0]) {
    brunoConfig.openapi[0] = { ...brunoConfig.openapi[0], lastSyncDate, specHash };
  };

  await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);
  return { lastSyncDate, specHash };
};

/**
 * Clean up stored spec files and metadata for a collection (called when a collection is removed).
 */
const cleanupSpecFilesForCollection = (collectionPath) => {
  const meta = loadSpecMetadata();
  const entries = meta[collectionPath] || [];
  for (const entry of entries) {
    const specPath = path.join(getSpecsDir(), entry.filename);
    if (fs.existsSync(specPath)) fs.unlinkSync(specPath);
  }
  if (entries.length > 0) {
    delete meta[collectionPath];
    saveSpecMetadata(meta);
  }
  forgetSource(collectionPath);
};

/**
 * Replace {{var}} tokens in a JSON string with placeholder strings so the
 * result can be passed to JSON.parse without syntax errors.
 *
 * A token is emitted with a position-tagged sentinel so unmasking is
 * unambiguous and never disturbs surrounding JSON syntax:
 *   - inside a string value -> bare   `<prefix>_S_<idx>` (stays in the string)
 *   - as a bare JSON value   -> quoted `"<prefix>_V_<idx>"` (valid JSON value)
 * The S/V tag lets unmask strip exactly the quotes it added for V tokens while
 * leaving the surrounding string delimiters of S tokens intact. The sentinel is
 * wrapped in a Unicode private-use delimiter (U+E000) that cannot realistically
 * appear in a request body, so it never collides with real text and survives
 * JSON.parse/stringify unescaped. Sentinels are transient — they only exist
 * between mask and unmask, never on disk.
 *
 * Returns { masked, vars } where vars is the ordered list of original tokens.
 */
// U+E000 (private use area) delimiter — effectively un-typeable in a real body.
const SENTINEL = String.fromCharCode(0xe000);
const maskJsonInterpolations = (str, prefix = 'BRUNO_VAR') => {
  const vars = [];
  let out = '';
  let inString = false;
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '"') {
      // Count preceding backslashes: an even count means this quote is not
      // escaped (handles string values ending in a literal backslash, e.g. "C:\\").
      let backslashes = 0;
      let j = i - 1;
      while (j >= 0 && str[j] === '\\') {
        backslashes++; j--;
      }
      if (backslashes % 2 === 0) inString = !inString;
      out += ch;
      i++;
      continue;
    }
    if (ch === '{' && str[i + 1] === '{') {
      const end = str.indexOf('}}', i + 2);
      if (end !== -1) {
        const token = str.slice(i, end + 2);
        const idx = vars.length;
        vars.push(token);
        out += inString
          ? `${SENTINEL}${prefix}_S_${idx}${SENTINEL}`
          : `"${SENTINEL}${prefix}_V_${idx}${SENTINEL}"`;
        i = end + 2;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return { masked: out, vars };
};

/**
 * Replace placeholders injected by maskJsonInterpolations back with the
 * original {{var}} tokens.
 *
 * Value-position (V) sentinels are matched WITH the quotes mask added and
 * restored to a bare {{var}}. In-string (S) sentinels are matched bare so the
 * string's own delimiters are left untouched. The S/V tag prevents the unmask
 * from ever consuming a real JSON string quote.
 */
const unmaskJsonInterpolations = (str, vars, prefix = 'BRUNO_VAR') => {
  const restore = (n, m) => (vars[Number(n)] !== undefined ? vars[Number(n)] : m);
  return str
    .replace(new RegExp(`"${SENTINEL}${prefix}_V_(\\d+)${SENTINEL}"`, 'g'), (m, n) => restore(n, m))
    .replace(new RegExp(`${SENTINEL}${prefix}_S_(\\d+)${SENTINEL}`, 'g'), (m, n) => restore(n, m));
};

const MASKED_BARE_VARIABLE = new RegExp(`^${SENTINEL}\\w+_V_\\d+${SENTINEL}$`);

const isMaskedBareVariable = (value) => typeof value === 'string' && MASKED_BARE_VARIABLE.test(value);

// ---------------------------------------------------------------------------
// JSON value merge helpers
// ---------------------------------------------------------------------------

const setOwn = (target, key, value) => Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });

const operationAt = (spec, pathKey, operationKey) => {
  const pathItem = derefSpecObject(spec, spec.paths[pathKey]);
  const operation = isPlainObject(pathItem) ? pathItem[operationKey] : undefined;
  return isPlainObject(operation) ? operation : undefined;
};

const declaredBodyOf = (spec, method, endpointPath) => {
  if (!isPlainObject(spec) || !isPlainObject(spec.paths)) return undefined;
  const target = normalizeUrlPath(endpointPath);
  const operationKey = String(method).toLowerCase();
  const matches = (pathKey) => normalizeUrlPath(pathKey) === target && operationAt(spec, pathKey, operationKey) !== undefined;
  const templatePath = String(endpointPath).replace(/:([^/]+)/g, '{$1}');
  const pathKey = Object.hasOwn(spec.paths, templatePath) && matches(templatePath) ? templatePath : Object.keys(spec.paths).find(matches);
  if (pathKey === undefined) return undefined;
  const requestBody = derefSpecObject(spec, operationAt(spec, pathKey, operationKey).requestBody);
  const media = isPlainObject(requestBody) && isPlainObject(requestBody.content) ? Object.values(requestBody.content)[0] : undefined;
  return isPlainObject(media) ? declaredSchemaNode(spec, [media.schema]) : undefined;
};

const withoutUndeclaredFields = (userVal, declared, shapeOpen = false) => {
  if (shapeOpen) return userVal;
  if (Array.isArray(userVal)) return itemsLeaveShapeOpen(declared) ? userVal : userVal.map((item) => withoutUndeclaredFields(item, declaredItems(declared)));
  if (!isPlainObject(userVal) || declaredKeysOf(declared).length === 0) return userVal;
  const out = {};
  for (const key of Object.keys(userVal)) {
    if (declaresKey(declared, key)) setOwn(out, key, withoutUndeclaredFields(userVal[key], declaredChild(declared, key), keyLeavesShapeOpen(declared, key)));
  }
  return out;
};

const jsonNodeTypeChanged = (userVal, specVal, declared) => {
  if (userVal === null || userVal === undefined) return false;
  const userHasStructure = isPlainObject(userVal) || Array.isArray(userVal);
  if (userHasStructure && declaresOnlyScalars(declared)) return true;
  if (declaresTypeOf(declared, userVal)) return false;
  if (isPlainObject(specVal)) return !isPlainObject(userVal);
  if (Array.isArray(specVal)) return !Array.isArray(userVal);
  return userHasStructure && declared === undefined;
};

/**
 * Recursively merge a user JSON value with a spec JSON value.
 *
 * Rules (when preserveValues=true):
 *   - Open:   a property whose schema offers a choice of shapes (more than one non-null oneOf/anyOf
 *             alternative, also through allOf or a single non-null alternative that offers one) and
 *             has no type, properties or example of its own, behind its $ref or in its allOf parts,
 *             or an item of an array without example whose items offer such a choice (shapeOpen),
 *             keeps the user value as written, also where the spec template lacks it.
 *   - Object: walk spec keys; keep user value when present, use spec default otherwise,
 *             except for a key that only another oneOf/anyOf alternative declares than the
 *             one the user object is written for (matched by discriminator, otherwise the
 *             only alternative declaring the most of its keys).
 *             Keys present in user but absent in spec are dropped, unless the body schema
 *             (declared) declares them, in any oneOf/anyOf/allOf alternative.
 *             An empty spec object (a free-form map, or a composed schema the converter leaves
 *             as {}) keeps the user object; when the schema declares properties for it, only
 *             those are kept.
 *   - Array:  if user array is empty, return spec template, or the user array when its items
 *             offer such a choice and the array has no example.
 *             Otherwise re-shape each user element against the first spec element as template.
 *   - Scalar: keep user value unless it is undefined.
 *
 * When preserveValues=false the spec value is returned as-is.
 */
const mergeJsonValues = (userVal, specVal, preserveValues = true, declared, shapeOpen = false, restoreSpecTypes = false) => {
  if (!preserveValues) return specVal;
  if (shapeOpen) return restoreSpecTypes && !isMaskedBareVariable(userVal) && noAlternativeAllows(declared, userVal) ? specVal : userVal;
  if (restoreSpecTypes && !isMaskedBareVariable(userVal) && jsonNodeTypeChanged(userVal, specVal, declared)) return specVal;
  if (isPlainObject(specVal) && isPlainObject(userVal)) {
    if (Object.keys(specVal).length === 0) return withoutUndeclaredFields(userVal, declared);
    const otherBranchKeys = otherAlternativeKeys(declared, userVal);
    const missingDiscriminator = restoreSpecTypes ? missingDiscriminatorOf(declared, userVal) : undefined;
    const out = {};
    for (const key of Object.keys(specVal)) {
      if (Object.hasOwn(userVal, key)) setOwn(out, key, mergeJsonValues(userVal[key], specVal[key], preserveValues, declaredChild(declared, key), keyLeavesShapeOpen(declared, key), restoreSpecTypes));
      else if (key === missingDiscriminator?.propertyName) setOwn(out, key, missingDiscriminator.value);
      else if (!otherBranchKeys.has(key)) setOwn(out, key, specVal[key]);
    }
    for (const key of Object.keys(userVal)) {
      if (!Object.hasOwn(specVal, key) && declaresKey(declared, key)) setOwn(out, key, withoutUndeclaredFields(userVal[key], declaredChild(declared, key), keyLeavesShapeOpen(declared, key)));
    }
    return out;
  }
  if (Array.isArray(specVal) && Array.isArray(userVal)) {
    const itemsOpen = itemsLeaveShapeOpen(declared);
    if (userVal.length === 0) return itemsOpen ? userVal : specVal;
    const template = specVal.length > 0 ? specVal[0] : undefined;
    if (template === undefined) return userVal;
    const declaredItem = declaredItems(declared);
    return userVal.map((el) => mergeJsonValues(el, template, preserveValues, declaredItem, itemsOpen, restoreSpecTypes));
  }
  return userVal === undefined ? specVal : userVal;
};

/**
 * Merge a user request body (mode=json) with a spec request body.
 *
 * Uses disjoint mask prefixes (BRU_U / BRU_S) so user and spec {{var}}
 * tokens never collide.  Falls back to the verbatim user body when the user
 * JSON is unparseable (e.g. contains a work-in-progress template), and keeps
 * the user JSON as it is when the spec body has no JSON template (no schema).
 */
const mergeJsonBody = (userBody, specBody, preserveValues = true, declared, restoreSpecTypes = false) => {
  if (!preserveValues || !userBody?.json) return specBody;
  if (!specBody?.json) return { ...specBody, mode: 'json', json: userBody.json };
  try {
    const u = maskJsonInterpolations(userBody.json, 'BRU_U');
    const s = maskJsonInterpolations(specBody.json, 'BRU_S');
    const userJson = JSON.parse(u.masked);
    if (restoreSpecTypes && userJson === null) return specBody;
    const merged = mergeJsonValues(userJson, JSON.parse(s.masked), preserveValues, declared, false, restoreSpecTypes);
    if (restoreSpecTypes && _.isEqual(merged, userJson)) return { ...specBody, mode: 'json', json: userBody.json };
    let json = JSON.stringify(merged, null, 2);
    json = unmaskJsonInterpolations(json, u.vars, 'BRU_U');
    json = unmaskJsonInterpolations(json, s.vars, 'BRU_S');
    return { ...specBody, mode: 'json', json };
  } catch (e) {
    console.warn('[openapi-sync] mergeJsonBody fallback to verbatim user body:', e.message);
    return { ...userBody };
  }
};

const MULTIPART_FIELD_TYPES = ['text', 'file'];

const mergeFieldEntry = (specEntry, userEntry, previousEntry, restoreSpecTypes = false) => {
  const enabled = userEntry.enabled ?? specEntry.enabled;
  const typeDiffers = MULTIPART_FIELD_TYPES.includes(specEntry.type) && MULTIPART_FIELD_TYPES.includes(userEntry.type) && userEntry.type !== specEntry.type;
  const description = restoreSpecTypes ? (userEntry.description || specEntry.description) : (specEntry.description || userEntry.description);
  const notes = {
    ...(description !== undefined ? { description } : {}),
    ...(userEntry.annotations !== undefined ? { annotations: userEntry.annotations } : {})
  };
  if (typeDiffers && (restoreSpecTypes || (previousEntry !== undefined && previousEntry.type !== specEntry.type))) return { ...specEntry, enabled, ...notes };
  return {
    ...specEntry,
    ...(typeDiffers ? { type: userEntry.type } : {}),
    value: userEntry.value,
    enabled,
    ...(userEntry.contentType !== undefined ? { contentType: userEntry.contentType } : {}),
    ...notes
  };
};

/**
 * Merge a spec-defined list of {name,value,enabled,...} entries with the user's
 * entries. Each spec entry pairs with a user entry of the same key (`keyOf`, the
 * name by default) and value first (an enum choice keeps its `enabled`), then with
 * another one of the same key, an enabled one first (while the key is still an
 * enum, not with a value the spec dropped). Unless the key is an enum in the spec,
 * a disabled same-value entry yields to an enabled entry of the same key. A pair
 * keeps the user's value, `enabled`, `contentType` and annotations, and the user's
 * description when the spec has none or, with restoreSpecTypes, whenever the user
 * has one. An enum value the user does not have yet
 * comes in disabled while the user still has that param. A multipart field takes
 * the spec entry only when the spec switched it between text and file, or, with
 * restoreSpecTypes, when the user did. The spec defines membership: other user
 * entries are dropped, except a form field whose name the body schema declares
 * (declared) though the spec list leaves it out.
 */
const mergeFieldListPreserving = (specItems, existingItems, preserveValues = true, previousItems, { keyOf = (entry) => entry.name, declared, restoreSpecTypes = false } = {}) => {
  if (!preserveValues) return specItems || [];
  const spec = (specItems || []).filter(isPlainObject);
  const existing = (existingItems || []).filter(isPlainObject);
  const previous = previousItems && previousItems.filter(isPlainObject);
  const sameEntry = (a, b) => keyOf(a) === keyOf(b) && _.isEqual(a.value, b.value);
  const countOf = (list, key) => list.filter((entry) => keyOf(entry) === key).length;
  const isEnumInSpec = (key) => countOf(spec, key) > 1;
  const isEnumLike = (key) => isEnumInSpec(key) || (previous !== undefined && countOf(previous, key) > 1);
  const hasEnabledEntry = (key) => existing.some((entry) => keyOf(entry) === key && entry.enabled);
  const droppedEnumValue = (entry) => previous !== undefined && previous.some((p) => sameEntry(p, entry)) && !spec.some((s) => sameEntry(s, entry));
  const pairs = new Map();
  const used = new Set();
  const pair = (index, entry) => {
    pairs.set(index, entry);
    used.add(entry);
  };
  spec.forEach((specEntry, index) => {
    const key = keyOf(specEntry);
    const sameValue = existing.find((entry) => !used.has(entry) && sameEntry(entry, specEntry) && (entry.enabled || isEnumInSpec(key) || !hasEnabledEntry(key)));
    if (sameValue) pair(index, sameValue);
  });
  spec.forEach((specEntry, index) => {
    if (pairs.has(index)) return;
    const key = keyOf(specEntry);
    const candidates = existing.filter((entry) => !used.has(entry) && keyOf(entry) === key && !(isEnumInSpec(key) && droppedEnumValue(entry)));
    const next = candidates.find((entry) => entry.enabled) || candidates[0];
    if (next) pair(index, next);
  });
  const specKeys = new Set(spec.map(keyOf));
  const kept = existing.filter((entry) => !used.has(entry) && !specKeys.has(keyOf(entry)) && declaresKey(declared, keyOf(entry)));
  const userKeys = new Set([...used].map(keyOf));
  const merged = spec.map((specEntry, index) => {
    const userEntry = pairs.get(index);
    const key = keyOf(specEntry);
    if (!userEntry) return isEnumLike(key) && userKeys.has(key) ? { ...specEntry, enabled: false } : specEntry;
    return mergeFieldEntry(specEntry, userEntry, previous && previous.find((entry) => keyOf(entry) === key), restoreSpecTypes);
  });
  return [...merged, ...kept];
};

const previousListIn = (previous, key) => previous && (previous[key] || []);

const paramKey = (param) => `${param.type === 'path' ? 'path' : 'query'} ${param.name}`;

const urlWithQueryParams = (url, params, userUrl) => {
  if (typeof url !== 'string') return url;
  const base = url.split('?')[0];
  const written = typeof userUrl === 'string' && userUrl.includes('?') ? parseQueryParams(userUrl.slice(userUrl.indexOf('?') + 1)) : [];
  const query = buildQueryString(params.filter((param) => param.enabled && param.type === 'query').map((param) => {
    const index = written.findIndex((entry) => entry.name === param.name && (entry.value ?? '') === (param.value ?? ''));
    return index === -1 ? param : written.splice(index, 1)[0];
  }));
  return query ? `${base}?${query}` : base;
};

const headerKey = (header) => String(header.name).toLowerCase();

/**
 * Merge auth field-by-field for the active mode, mirroring the JSON-body merge:
 *   - same mode -> additive merge: take the spec's field set as the base, then
 *     let the user's values win on shared fields AND keep the user's own fields
 *     (so spec-introduced auth fields appear, user values + credentials survive).
 *   - different mode -> spec wins (the mode change is surfaced by detection).
 *   - none/inherit -> nothing to preserve, keep spec.
 *
 * Deliberate deviation from the body merge: we do NOT delete user fields that the
 * spec lacks. The OpenAPI securityScheme is sparse and does not express user
 * credentials (clientId/secret/token/username/password/PKCE/etc.), so removing
 * "spec-dropped" auth fields would wipe real user data. Field removals therefore
 * only take effect when preserve is OFF (full spec overwrite).
 */
const mergeAuth = (userAuth, specAuth, preserveValues = true) => {
  if (!preserveValues) return specAuth;
  const userMode = userAuth?.mode || 'none';
  const specMode = specAuth?.mode || 'none';
  if (userMode !== specMode) return specAuth;
  if (specMode === 'none' || specMode === 'inherit') return specAuth;
  const userSub = userAuth?.[specMode];
  if (userSub == null) return specAuth; // null or undefined -> nothing to preserve, keep spec
  const specSub = specAuth?.[specMode] || {};
  // spec fields as base + user fields/values on top (user wins on overlap).
  // New object so the merged result never aliases the caller's stored request.
  return { ...specAuth, [specMode]: { ...specSub, ...userSub } };
};

const RAW_BODY_MODES = ['xml', 'text', 'sparql'];

const comparableText = (text) => normalizeLineEndings(text).trim();

const textOf = (value) => (typeof value === 'string' ? comparableText(value) : '');

const textDiffers = (a, b) => textOf(a) !== textOf(b);

const nameAndDocs = (item) => ({ name: item?.name, docs: item?.request?.docs });

const changedNameAndDocs = (fromItem, toItem) => {
  const from = nameAndDocs(fromItem);
  const to = nameAndDocs(toItem);
  return ['name', 'docs'].filter((field) => textDiffers(from[field], to[field]));
};

const nameAndDocsFromSpec = (previousSpecItem, specItem, item) => {
  const previous = nameAndDocs(previousSpecItem);
  const spec = nameAndDocs(specItem);
  const own = nameAndDocs(item);
  return ['name', 'docs'].filter((field) =>
    typeof previous[field] === 'string'
    && textDiffers(previous[field], spec[field])
    && textDiffers(own[field], spec[field]));
};

const mergeRawBody = (userBody, specBody, mode, previousSpecBody) => {
  const userText = userBody[mode];
  if (typeof userText !== 'string') return userText ? { ...userBody } : { ...userBody, [mode]: specBody[mode] };
  const previousText = previousSpecBody.mode === mode ? previousSpecBody[mode] : undefined;
  if (!userText.trim() || (typeof previousText === 'string' && comparableText(previousText) === comparableText(userText))) {
    return { ...userBody, [mode]: specBody[mode] };
  }
  return { ...userBody };
};

/**
 * Merge a request body: same mode -> field-level merge per mode; different mode
 * -> spec wins. With the previous spec's body, an empty or unedited raw body
 * (xml, text, sparql) follows the spec; otherwise raw modes keep the user's body
 * verbatim.
 */
const mergeBody = (userBody, specBody, preserveValues = true, previousSpecBody, declared, restoreSpecTypes = false) => {
  if (!preserveValues || !userBody || !specBody) return specBody;
  const specMode = specBody.mode || 'none';
  const userMode = userBody.mode || 'none';
  if (specMode !== userMode) return specBody;
  if (specMode === 'json') return mergeJsonBody(userBody, specBody, preserveValues, declared, restoreSpecTypes);
  if (specMode === 'formUrlEncoded' || specMode === 'multipartForm') {
    const fields = mergeFieldListPreserving(specBody[specMode], userBody[specMode], preserveValues, previousListIn(previousSpecBody, specMode), { declared, restoreSpecTypes });
    return { ...specBody, [specMode]: fields };
  }
  // graphql stores a nested { query, variables } object — keep the user's, but
  // fall back to the spec's when the user body has none, and clone so the merged
  // result never aliases the caller's stored request.
  if (specMode === 'graphql') return { ...userBody, graphql: { ...(userBody.graphql || specBody.graphql) } };
  if (previousSpecBody !== undefined && RAW_BODY_MODES.includes(specMode)) return mergeRawBody(userBody, specBody, specMode, previousSpecBody);
  // without the previous spec body, raw modes (xml / text / sparql) keep the user's string payload; a shallow copy is safe
  return { ...userBody };
};

const hasSavedBlock = (block) => {
  if (Array.isArray(block)) return block.length > 0;
  if (typeof block === 'string') return block.trim() !== '';
  return isPlainObject(block);
};

/**
 * Merge spec params/headers with existing user values.
 * Matches by name + value to correctly handle enum-expanded params (multiple entries with same name).
 * Only preserves the user's enabled state; values come from the spec.
 */
const mergeWithUserValues = (specItems, existingItems) => {
  return (specItems || []).map((specItem) => {
    const existing = (existingItems || []).find(
      (e) => e.name === specItem.name && e.value === specItem.value
    );
    return existing ? { ...specItem, enabled: existing.enabled } : specItem;
  });
};

/**
 * Merge a spec item into an existing request, preserving collection-specific data
 * (tests, scripts, assertions) and user values for matching params/headers.
 *
 * fullReset: true = spec replaces the name and the entire request section (reset mode)
 *            false = only override url/method/body/auth from spec (sync mode), plus the
 *            name and docs the spec changed since the last sync; with
 *            preserveValues the url keeps the spec path and its query string is
 *            rebuilt from the enabled query params
 */
const mergeSpecIntoRequest = (existingRequest, specItem, { fullReset = false, preserveValues = true, previousSpecItem, declaredBody, restoreSpecTypes = false } = {}) => {
  if (fullReset) {
    const mergedParams = mergeWithUserValues(specItem.request.params, existingRequest.request?.params);
    const mergedHeaders = mergeWithUserValues(specItem.request.headers, existingRequest.request?.headers);
    return {
      ...existingRequest,
      name: specItem.name,
      request: {
        ...existingRequest.request,
        url: specItem.request.url,
        method: specItem.request.method,
        body: specItem.request.body,
        auth: specItem.request.auth,
        docs: specItem.request.docs,
        params: mergedParams || [],
        headers: mergedHeaders || []
      }
    };
  }

  // Sync mode: reconcile structure to the spec while preserving the user's values.
  const previousRequest = previousSpecItem && (previousSpecItem.request || {});
  const params = mergeFieldListPreserving(specItem.request.params, existingRequest.request?.params, preserveValues, previousListIn(previousRequest, 'params'), { keyOf: paramKey, restoreSpecTypes });
  const fromSpec = nameAndDocsFromSpec(previousSpecItem, specItem, existingRequest);
  const inSpecMode = (existing, spec) => (restoreSpecTypes && isPlainObject(existing) && isPlainObject(spec) && hasSavedBlock(existing[spec.mode])
    ? { ...existing, mode: spec.mode }
    : existing);
  const withOtherModeBlocks = (merged, existing) => (restoreSpecTypes && isPlainObject(merged) && isPlainObject(existing)
    ? { ...merged, ..._.omit(existing, ['mode', merged.mode]) }
    : merged);
  const existingBody = existingRequest.request?.body;
  const existingAuth = existingRequest.request?.auth;
  const body = mergeBody(inSpecMode(existingBody, specItem.request.body), specItem.request.body, preserveValues, previousRequest && (previousRequest.body || {}), declaredBody, restoreSpecTypes);
  const auth = mergeAuth(inSpecMode(existingAuth, specItem.request.auth), specItem.request.auth, preserveValues);
  return {
    ...existingRequest,
    ...(fromSpec.includes('name') && { name: specItem.name }),
    request: {
      ...existingRequest.request,
      url: preserveValues ? urlWithQueryParams(specItem.request.url, params, existingRequest.request?.url) : specItem.request.url,
      ...(fromSpec.includes('docs') && { docs: specItem.request.docs }),
      method: specItem.request.method,
      body: withOtherModeBlocks(body, existingBody),
      auth: withOtherModeBlocks(auth, existingAuth),
      params,
      headers: mergeFieldListPreserving(specItem.request.headers, existingRequest.request?.headers, preserveValues, previousListIn(previousRequest, 'headers'), { keyOf: headerKey, restoreSpecTypes })
    }
  };
};

/**
 * Ensure a tag-based folder exists in the collection directory.
 * Creates the folder and its folder.bru/folder.yml file if missing.
 * Returns the resolved target folder path (falls back to collectionPath on reserved/traversal names).
 */
const ensureTagFolder = async (collectionPath, folderName, format) => {
  const safeFolderName = sanitizeName(folderName);
  if (RESERVED_FOLDER_NAMES.some((r) => r.toLowerCase() === safeFolderName.toLowerCase())) {
    console.warn(`[OpenAPI Sync] Tag "${folderName}" sanitizes to reserved folder name "${safeFolderName}", placing requests in collection root`);
    return collectionPath;
  }
  const targetFolder = path.join(collectionPath, safeFolderName);
  if (!isPathInsideCollection(targetFolder, collectionPath)) {
    console.error(`[OpenAPI Sync] Path traversal blocked in folder name: ${folderName}`);
    return collectionPath;
  }
  if (!fs.existsSync(targetFolder)) {
    fs.mkdirSync(targetFolder, { recursive: true });
    const folderBruPath = path.join(targetFolder, `folder.${format}`);
    const folderContent = await stringifyFolder({ meta: { name: safeFolderName }, request: { auth: { mode: 'inherit' } } }, { format });
    await writeFile(folderBruPath, folderContent);
  }
  return targetFolder;
};

/**
 * Flatten a Bruno collection's items into a Map keyed by endpoint ID (METHOD:normalizedPath).
 * Each value includes the original item plus the parent folderName.
 */
const buildSpecItemsMap = (collectionItems) => {
  const map = new Map();
  const flatten = (items, parentFolder = null) => {
    for (const item of items) {
      if (item.type === 'folder' && item.items) {
        flatten(item.items, item.name);
      } else if (item.request) {
        const method = item.request.method?.toUpperCase() || 'GET';
        const urlPath = normalizeUrlPath(item.request.url);
        const id = `${method}:${urlPath}`;
        map.set(id, { ...item, folderName: parentFolder });
      }
    }
  };
  flatten(collectionItems);
  return map;
};

/**
 * Recursively extracts all key paths from a parsed JSON value (dot-notation).
 * Used to compare JSON body structure/schema without comparing values.
 */
const extractJsonKeys = (obj, prefix = '') => {
  const keys = [];
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const key of Object.keys(obj)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      keys.push(fullKey);
      keys.push(...extractJsonKeys(obj[key], fullKey));
    }
  } else if (Array.isArray(obj) && obj.length > 0) {
    // Only inspect first element (spec arrays always have one template item)
    keys.push(...extractJsonKeys(obj[0], `${prefix}[]`));
  }
  return keys;
};

const jsonTypeChanged = (userVal, specVal, declared, shapeOpen = false) => {
  if (shapeOpen) return noAlternativeAllows(declared, userVal);
  if (jsonNodeTypeChanged(userVal, specVal, declared)) return true;
  if (isPlainObject(specVal) && isPlainObject(userVal)) return Object.keys(specVal).some((key) => Object.hasOwn(userVal, key) && jsonTypeChanged(userVal[key], specVal[key], declaredChild(declared, key), keyLeavesShapeOpen(declared, key)));
  if (Array.isArray(specVal) && Array.isArray(userVal)) return specVal.length > 0 && userVal.some((item) => jsonTypeChanged(item, specVal[0], declaredItems(declared), itemsLeaveShapeOpen(declared)));
  return false;
};

/**
 * Compare two Bruno-format requests field-by-field.
 * Returns { hasDiff, changes } where changes is an array of human-readable strings.
 * With keptBySync, actualRequest is the user's request, and body content that a sync
 * with Preserve values keeps is not a change: a field the body schema (declaredBody)
 * declares, a free-form object, another oneOf branch, or JSON whose spec body has no
 * schema. A field type the user changed still is.
 */
const compareRequestFields = (specRequest, actualRequest, { keptBySync = false, declaredBody } = {}) => {
  // Compare parameters by name:type pairs (catches query<->path type changes)
  const specParamKeys = (specRequest.params || []).map((p) => `${p.name}:${p.type || 'query'}`).sort();
  const actualParamKeys = (actualRequest.params || []).map((p) => `${p.name}:${p.type || 'query'}`).sort();

  // Compare headers (by name)
  const specHeaderNames = (specRequest.headers || []).map((h) => h.name).sort();
  const actualHeaderNames = (actualRequest.headers || []).map((h) => h.name).sort();

  // Check for differences
  const paramsDiff = JSON.stringify(specParamKeys) !== JSON.stringify(actualParamKeys);
  const headersDiff = JSON.stringify(specHeaderNames) !== JSON.stringify(actualHeaderNames);

  // Check body mode difference
  const specBodyMode = specRequest.body?.mode || 'none';
  const actualBodyMode = actualRequest.body?.mode || 'none';
  const bodyDiff = specBodyMode !== actualBodyMode;

  // Check auth mode difference
  const specAuthMode = specRequest.auth?.mode || 'none';
  const actualAuthMode = actualRequest.auth?.mode || 'none';
  const authDiff = specAuthMode !== actualAuthMode;

  // Check form field names when body modes match and mode is form-based
  let formFieldsDiff = false;
  let specFormFieldNames = [];
  let actualFormFieldNames = [];
  if (!bodyDiff && (specBodyMode === 'formUrlEncoded' || specBodyMode === 'multipartForm')) {
    const specFields = specRequest.body?.[specBodyMode] || [];
    const actualFields = (actualRequest.body?.[specBodyMode] || []).filter((field) => !(keptBySync && !specFields.some((f) => f.name === field.name) && declaresKey(declaredBody, field.name)));
    if (specBodyMode === 'multipartForm') {
      specFormFieldNames = specFields.map((f) => `${f.name}:${f.type || 'text'}`).sort();
      actualFormFieldNames = actualFields.map((f) => `${f.name}:${f.type || 'text'}`).sort();
    } else {
      specFormFieldNames = specFields.map((f) => f.name).sort();
      actualFormFieldNames = actualFields.map((f) => f.name).sort();
    }
    formFieldsDiff = JSON.stringify(specFormFieldNames) !== JSON.stringify(actualFormFieldNames);
  }

  // Check JSON body structure when both sides use json mode
  let jsonBodyDiff = false;
  if (!bodyDiff && specBodyMode === 'json') {
    try {
      const specJson = specRequest.body?.json ? JSON.parse(specRequest.body.json) : null;
      const actualJson = actualRequest.body?.json ? JSON.parse(actualRequest.body.json) : null;
      if (specJson !== null && actualJson !== null) {
        const expectedJson = keptBySync ? mergeJsonValues(actualJson, specJson, true, declaredBody) : specJson;
        const expectedKeys = extractJsonKeys(expectedJson).sort();
        const actualKeys = extractJsonKeys(actualJson).sort();
        jsonBodyDiff = JSON.stringify(expectedKeys) !== JSON.stringify(actualKeys) || (keptBySync && jsonTypeChanged(actualJson, specJson, declaredBody));
      } else if ((specJson === null) !== (actualJson === null)) {
        jsonBodyDiff = !(keptBySync && specJson === null);
      }
    } catch (e) {
      // Malformed JSON — skip structural comparison
    }
  }

  const hasDiff = paramsDiff || headersDiff || bodyDiff || authDiff || formFieldsDiff || jsonBodyDiff;

  const changes = [];
  if (hasDiff) {
    if (paramsDiff) {
      const addedParams = actualParamKeys.filter((p) => !specParamKeys.includes(p));
      const removedParams = specParamKeys.filter((p) => !actualParamKeys.includes(p));
      if (addedParams.length) changes.push(`+${addedParams.length} params`);
      if (removedParams.length) changes.push(`-${removedParams.length} params`);
    }
    if (headersDiff) {
      const addedHeaders = actualHeaderNames.filter((h) => !specHeaderNames.includes(h));
      const removedHeaders = specHeaderNames.filter((h) => !actualHeaderNames.includes(h));
      if (addedHeaders.length) changes.push(`+${addedHeaders.length} headers`);
      if (removedHeaders.length) changes.push(`-${removedHeaders.length} headers`);
    }
    if (bodyDiff) changes.push(`body: ${actualBodyMode}`);
    if (authDiff) changes.push(`auth: ${actualAuthMode}`);
    if (formFieldsDiff) {
      const addedFields = actualFormFieldNames.filter((f) => !specFormFieldNames.includes(f));
      const removedFields = specFormFieldNames.filter((f) => !actualFormFieldNames.includes(f));
      if (addedFields.length) changes.push(`+${addedFields.length} form fields`);
      if (removedFields.length) changes.push(`-${removedFields.length} form fields`);
    }
    if (jsonBodyDiff) changes.push('body schema');
  }

  return { hasDiff, changes };
};

const collectionRootAuth = (collectionPath) => {
  const format = getCollectionFormat(collectionPath);
  const rootPath = path.join(collectionPath, format === 'yml' ? 'opencollection.yml' : 'collection.bru');
  if (!fs.existsSync(rootPath)) return { mode: 'none' };
  const parsed = parseCollection(fs.readFileSync(rootPath, 'utf8'), { format });
  return (format === 'yml' ? parsed?.collectionRoot : parsed)?.request?.auth ?? { mode: 'none' };
};

const specConversionOptions = (brunoConfig, collectionPath) => {
  const syncConfig = brunoConfig?.openapi?.[0];
  return {
    groupBy: syncConfig?.groupBy || 'tags',
    authPlacement: syncConfig?.authPlacement,
    requestNameSource: syncConfig?.requestNameSource,
    ...(syncConfig?.authPlacement === 'collection' && collectionPath && { collectionAuth: collectionRootAuth(collectionPath) })
  };
};

const storedSpecPathFor = (collectionPath, brunoConfig) => {
  const sourceUrl = brunoConfig?.openapi?.[0]?.sourceUrl;
  const specEntry = sourceUrl ? getSpecEntryForUrl(collectionPath) : null;
  const specPath = specEntry ? path.join(getSpecsDir(), specEntry.filename) : null;
  return specPath && fs.existsSync(specPath) ? specPath : null;
};

/**
 * Load the stored spec for a collection and convert it to Bruno collection format.
 * Throws if no stored spec file exists.
 */
const loadStoredSpecCollection = (collectionPath, brunoConfig) => {
  const specPath = storedSpecPathFor(collectionPath, brunoConfig);

  if (!specPath) {
    throw new Error('No stored spec file found. Please sync with remote spec first.');
  }

  const specRaw = fs.readFileSync(specPath, 'utf8');
  const storedSpec = parseSpec(specRaw);
  return openApiToBruno(storedSpec, specConversionOptions(brunoConfig, collectionPath));
};

const loadStoredSpecIfAny = (collectionPath, brunoConfig) => {
  try {
    const specPath = storedSpecPathFor(collectionPath, brunoConfig);
    if (!specPath) return null;
    const storedSpec = parseSpec(fs.readFileSync(specPath, 'utf8'));
    if (isPlainObject(storedSpec)) return storedSpec;
    console.warn(`[OpenAPI Sync] The stored spec ${specPath} is not an object, continuing without it`);
  } catch (err) {
    console.warn('[OpenAPI Sync] Could not load the stored spec, continuing without it:', err);
  }
  return null;
};

const storedSpecCollectionOf = (storedSpec, conversionOptions) => {
  if (!storedSpec) return null;
  try {
    return openApiToBruno(storedSpec, conversionOptions);
  } catch (err) {
    console.warn('[OpenAPI Sync] Could not convert the stored spec, continuing without it:', err);
    return null;
  }
};

const EMPTY_SPEC_ITEM = { request: { body: {} } };

const previousSpecItemFor = (storedCollection, method, endpointPath) =>
  findItemInCollection(storedCollection?.items || [], method, endpointPath)?.item || EMPTY_SPEC_ITEM;

const mergeOptionsFor = (collectionPath, brunoConfig, newSpec, { preserveValues, conversionOptions, restoreSpecTypes = false }) => {
  const storedSpec = newSpec ? loadStoredSpecIfAny(collectionPath, brunoConfig) : null;
  const storedCollection = _.once(() => storedSpecCollectionOf(storedSpec, conversionOptions));
  return (method, endpointPath) => ({
    preserveValues,
    previousSpecItem: previousSpecItemFor(storedCollection(), method, endpointPath),
    declaredBody: declaredBodyOf(newSpec, method, endpointPath),
    restoreSpecTypes
  });
};

const registerOpenAPISyncIpc = (mainWindow) => {
  ipcMain.handle('renderer:check-openapi-updates', async (event, {
    collectionUid, collectionPath, sourceUrl, storedSpecHash, environmentContext
  }) => {
    try {
      const result = await fetchSpecFromSource({ collectionUid, collectionPath, sourceUrl, environmentContext });
      if (result.error) {
        return { hasUpdates: false, error: result.error, errorCode: result.errorCode };
      }
      const remoteSpecHash = generateSpecHash(result.spec);
      return { hasUpdates: storedSpecHash !== remoteSpecHash, remoteSpecHash };
    } catch (error) {
      console.error('[OpenAPI Sync] Lightweight check error:', error.message);
      return { hasUpdates: false, error: error.message };
    }
  });

  ipcMain.handle('renderer:compare-openapi-specs', async (event, {
    collectionUid, collectionPath, sourceUrl, environmentContext
  }) => {
    try {
      // Compare two OpenAPI specs by converting both to Bruno format and using field-level comparison.
      // This ensures specDrift uses the same comparison sensitivity as collectionDrift/remoteDrift.
      const compareSpecs = (oldSpec, newSpec, conversionOptions) => {
        // Convert both specs to Bruno collection format
        const oldBruno = oldSpec ? openApiToBruno(oldSpec, conversionOptions) : { items: [] };
        const newBruno = newSpec ? openApiToBruno(newSpec, conversionOptions) : { items: [] };

        // Build endpoint maps keyed by METHOD:normalizedPath
        const oldItems = buildSpecItemsMap(oldBruno.items || []);
        const newItems = buildSpecItemsMap(newBruno.items || []);

        const added = [];
        const removed = [];
        const modified = [];
        const unchanged = [];

        for (const [id, newItem] of newItems) {
          const colonIndex = id.indexOf(':');
          const method = id.substring(0, colonIndex);
          const urlPath = id.substring(colonIndex + 1);

          if (!oldItems.has(id)) {
            added.push({ id, method, path: urlPath, name: newItem.name });
          } else {
            const oldItem = oldItems.get(id);
            const { hasDiff, changes } = compareRequestFields(oldItem.request, newItem.request);
            const nameAndDocsChanges = changedNameAndDocs(oldItem, newItem);
            if (hasDiff || nameAndDocsChanges.length > 0) {
              modified.push({ id, method, path: urlPath, name: newItem.name, changes: [...changes, ...nameAndDocsChanges].join(', ') });
            } else {
              unchanged.push({ id, method, path: urlPath, name: newItem.name });
            }
          }
        }

        for (const [id] of oldItems) {
          if (!newItems.has(id)) {
            const colonIndex = id.indexOf(':');
            const method = id.substring(0, colonIndex);
            const urlPath = id.substring(colonIndex + 1);
            const oldItem = oldItems.get(id);
            removed.push({ id, method, path: urlPath, name: oldItem.name });
          }
        }

        // Compare metadata (title, version, description)
        const oldTitle = oldSpec?.info?.title || null;
        const newTitle = newSpec?.info?.title || null;
        const titleChanged = oldTitle !== newTitle;

        const oldVersion = oldSpec?.info?.version || null;
        const newVersion = newSpec?.info?.version || null;
        const versionChanged = oldVersion !== newVersion;

        const oldDescription = oldSpec?.info?.description || null;
        const newDescription = newSpec?.info?.description || null;
        const descriptionChanged = oldDescription !== newDescription;

        const metadataChanged = titleChanged || versionChanged || descriptionChanged;

        return {
          added,
          removed,
          modified,
          unchanged,
          // Metadata changes
          titleChanged,
          storedTitle: oldTitle,
          newTitle,
          versionChanged,
          storedVersion: oldVersion,
          newVersion,
          descriptionChanged,
          storedDescription: oldDescription,
          newDescription,
          metadataChanged,
          hasChanges: added.length > 0 || removed.length > 0 || modified.length > 0 || metadataChanged
        };
      };

      const specEntry = getSpecEntryForUrl(collectionPath);
      const storedSpecPath = specEntry ? path.join(getSpecsDir(), specEntry.filename) : null;

      let storedSpec = null;
      let storedContent = '';
      const storedSpecMissing = !storedSpecPath || !fs.existsSync(storedSpecPath);
      if (!storedSpecMissing) {
        storedContent = fs.readFileSync(storedSpecPath, 'utf8');
        storedSpec = parseSpec(storedContent);
      }

      const fetchResult = await fetchSpecFromSource({ collectionUid, collectionPath, sourceUrl, environmentContext });
      if (fetchResult.error) {
        return {
          isValid: false,
          error: fetchResult.error,
          errorCode: fetchResult.errorCode,
          storedSpec,
          storedSpecMissing
        };
      }

      const newSpecContent = fetchResult.content;
      const newSpec = fetchResult.spec;

      if (!isValidOpenApiSpec(newSpec)) {
        const error = newSpec?.swagger
          ? 'Swagger 2.0 is not supported. Please convert your spec to OpenAPI 3.x.'
          : 'The source does not contain a valid OpenAPI 3.x specification';
        return {
          isValid: false,
          error,
          added: [],
          removed: [],
          unchanged: [],
          hasChanges: false
        };
      }

      // Check for title/name changes
      const storedTitle = storedSpec?.info?.title || null;
      const newTitle = newSpec?.info?.title || null;
      const titleChanged = storedSpec && storedTitle && newTitle && storedTitle !== newTitle;

      // Generate hashes for quick change detection
      const storedSpecHash = generateSpecHash(storedSpec);
      const remoteSpecHash = generateSpecHash(newSpec);
      const hasRemoteChanges = storedSpecHash !== remoteSpecHash;

      // Read the conversion options from brunoConfig for consistent spec conversion
      let conversionOptions = specConversionOptions(null);
      try {
        const { brunoConfig } = loadBrunoConfig(collectionPath);
        conversionOptions = specConversionOptions(brunoConfig, collectionPath);
      } catch (e) {
        // Keep the defaults if brunoConfig is not available
      }

      const diff = compareSpecs(storedSpec, newSpec, conversionOptions);

      // Detect remote spec format and determine correct filename
      const remoteIsYaml = isYamlContent(newSpecContent);
      const correctSpecFilename = remoteIsYaml ? 'openapi.yaml' : 'openapi.json';

      // Generate unified diff for text diff view
      const { createTwoFilesPatch } = require('diff');
      const prettyStored = prettyPrintSpec(storedContent);
      const prettyNew = prettyPrintSpec(newSpecContent);
      const totalLines = Math.max(
        prettyStored.split('\n').length,
        prettyNew.split('\n').length
      );
      const unifiedDiff = createTwoFilesPatch(
        correctSpecFilename, correctSpecFilename,
        prettyStored, prettyNew,
        'Current Spec', 'New Spec',
        { context: totalLines }
      );

      return {
        ...diff,
        isValid: true,
        storedSpec,
        newSpec,
        newSpecContent,
        specFilename: correctSpecFilename,
        // Hash comparison for quick change detection
        hasRemoteChanges,
        storedSpecHash,
        remoteSpecHash,
        storedSpecMissing,
        // Metadata
        titleChanged,
        storedTitle,
        newTitle,
        // Text diff
        unifiedDiff
      };
    } catch (error) {
      console.error('Error comparing OpenAPI specs:', error);
      throw error;
    }
  });

  // Collection Drift Detection - compare stored spec (converted to bru) vs actual .bru files
  ipcMain.handle('renderer:get-collection-drift', async (event, { collectionPath, compareSpec }) => {
    try {
      let brunoConfig;
      try {
        ({ brunoConfig } = loadBrunoConfig(collectionPath));
      } catch (err) {
        return { error: err.message };
      }

      // Load spec to compare against — use compareSpec if provided, otherwise read stored spec from disk
      let specToCompare;

      if (compareSpec) {
        specToCompare = compareSpec;
      } else {
        const driftSourceUrl = brunoConfig?.openapi?.[0]?.sourceUrl;
        const driftSpecEntry = driftSourceUrl ? getSpecEntryForUrl(collectionPath) : null;
        const storedSpecPath = driftSpecEntry ? path.join(getSpecsDir(), driftSpecEntry.filename) : null;

        if (!storedSpecPath || !fs.existsSync(storedSpecPath)) {
          return {
            error: null,
            noStoredSpec: true,
            inSync: [],
            modified: [],
            edited: [],
            localOnly: [],
            missing: [],
            specEndpointCount: 0,
            collectionEndpointCount: 0
          };
        }

        const storedContent = fs.readFileSync(storedSpecPath, 'utf8');
        specToCompare = parseSpec(storedContent);
      }

      // Convert spec to Bruno collection format
      const conversionOptions = specConversionOptions(brunoConfig, collectionPath);
      const specAsCollection = openApiToBruno(specToCompare, conversionOptions);

      // Build map of expected items by endpoint ID (method:path)
      const specItems = buildSpecItemsMap(specAsCollection.items || []);
      const storedCollection = compareSpec ? storedSpecCollectionOf(loadStoredSpecIfAny(collectionPath, brunoConfig), conversionOptions) : null;
      const storedSpecItems = buildSpecItemsMap(storedCollection?.items || []);

      // Scan and parse collection endpoints from disk
      const scanCollectionFiles = (dirPath, relativePath = '') => {
        const files = [];
        if (!fs.existsSync(dirPath)) return files;
        const entries = fs.readdirSync(dirPath);
        for (const entry of entries) {
          const fullPath = path.join(dirPath, entry);
          const relPath = relativePath ? path.join(relativePath, entry) : entry;
          if (RESERVED_FOLDER_NAMES.includes(entry)) continue;
          const stats = fs.statSync(fullPath);
          if (stats.isDirectory()) {
            files.push(...scanCollectionFiles(fullPath, relPath));
          } else if ((entry.endsWith('.bru') || entry.endsWith('.yml') || entry.endsWith('.yaml'))
            && !isFolderOrCollectionFile(entry, dirPath, collectionPath)) {
            files.push({ fullPath, relativePath: relPath });
          }
        }
        return files;
      };

      const collectionFiles = scanCollectionFiles(collectionPath);
      const collectionEndpoints = [];
      for (const { fullPath, relativePath } of collectionFiles) {
        try {
          const content = fs.readFileSync(fullPath, 'utf8');
          const fileFormat = fullPath.endsWith('.yml') || fullPath.endsWith('.yaml') ? 'yml' : 'bru';
          const parsed = parseRequest(content, { format: fileFormat });
          if (!parsed?.request) continue;
          collectionEndpoints.push({
            fullPath,
            relativePath,
            item: parsed,
            name: parsed.meta?.name || parsed.name || path.basename(fullPath)
          });
        } catch (err) {
          console.error(`[Collection Drift] Error parsing ${fullPath}:`, err.message);
        }
      }

      // Compare each collection endpoint against spec
      const result = {
        inSync: [],
        modified: [],
        edited: [],
        localOnly: [],
        missing: []
      };

      const foundEndpointIds = new Set();

      for (const { fullPath, relativePath, item: actualItem, name: itemName } of collectionEndpoints) {
        const actualRequest = actualItem.request;
        const method = actualRequest.method?.toUpperCase() || 'GET';
        const urlPath = normalizeUrlPath(actualRequest.url);
        const id = `${method}:${urlPath}`;

        foundEndpointIds.add(id);

        const specItem = specItems.get(id);
        if (!specItem) {
          // Endpoint exists in collection but not in spec
          result.localOnly.push({
            id,
            method,
            path: urlPath,
            filePath: relativePath,
            pathname: fullPath,
            name: itemName
          });
        } else {
          // Compare key fields to detect drift. Against the stored spec, modified leaves out what a Preserve values sync keeps, and edited keeps every change for the conflict check
          const anyChange = compareRequestFields(specItem.request, actualRequest);
          const { hasDiff, changes } = compareSpec ? anyChange : compareRequestFields(specItem.request, actualRequest, { keptBySync: true, declaredBody: declaredBodyOf(specToCompare, method, urlPath) });
          const storedSpecItem = storedSpecItems.get(id);
          const nameAndDocsChanges = nameAndDocsFromSpec(storedSpecItem, specItem, actualItem);
          const locallyEditedFields = changedNameAndDocs(storedSpecItem, actualItem);
          const conflictingFields = nameAndDocsChanges.filter((field) => locallyEditedFields.includes(field));

          if (anyChange.hasDiff || hasDiff) {
            result.edited.push({ id, method, path: urlPath, filePath: relativePath, pathname: fullPath, name: itemName });
          }
          if (hasDiff || nameAndDocsChanges.length > 0) {
            result.modified.push({
              id,
              method,
              path: urlPath,
              filePath: relativePath,
              pathname: fullPath,
              name: itemName,
              changes: [...changes, ...nameAndDocsChanges].join(', '),
              conflictingFields,
              actualRequest: { request: actualRequest },
              specItem
            });
          } else {
            result.inSync.push({
              id,
              method,
              path: urlPath,
              filePath: relativePath,
              pathname: fullPath,
              name: itemName
            });
          }
        }
      }

      // Find endpoints in spec but missing from collection
      for (const [id, specItem] of specItems) {
        if (!foundEndpointIds.has(id)) {
          // Split only on first colon to preserve :param in paths
          const colonIndex = id.indexOf(':');
          const method = id.substring(0, colonIndex);
          const urlPath = id.substring(colonIndex + 1);
          result.missing.push({
            id,
            method,
            path: urlPath,
            name: specItem.name || specItem.request?.url || id
          });
        }
      }

      return {
        error: null,
        noStoredSpec: false,
        ...result,
        specEndpointCount: specItems.size,
        collectionEndpointCount: collectionEndpoints.length
      };
    } catch (error) {
      console.error('Error getting collection drift:', error);
      throw error;
    }
  });

  // Get endpoint diff data for visual comparison (spec vs collection)
  ipcMain.handle('renderer:get-endpoint-diff-data', async (event, { collectionPath, endpointId, pathname, newSpec, preserveValues = true, resetToSpec = false }) => {
    try {
      let brunoConfig;
      try {
        ({ brunoConfig } = loadBrunoConfig(collectionPath));
      } catch (err) {
        return { error: err.message };
      }

      // Parse endpoint ID (format: "METHOD:path")
      const [method, ...pathParts] = endpointId.split(':');
      const endpointPath = pathParts.join(':'); // Rejoin in case path contains ':'

      let specToUse = resetToSpec ? null : newSpec;
      if (!specToUse) {
        const diffSourceUrl = brunoConfig?.openapi?.[0]?.sourceUrl;
        const diffSpecEntry = diffSourceUrl ? getSpecEntryForUrl(collectionPath) : null;
        const storedSpecPath = diffSpecEntry ? path.join(getSpecsDir(), diffSpecEntry.filename) : null;
        if (storedSpecPath && fs.existsSync(storedSpecPath)) {
          const content = fs.readFileSync(storedSpecPath, 'utf8');
          specToUse = parseSpec(content);
        }
      }

      if (!specToUse) {
        return { error: 'No spec available' };
      }

      // Convert spec to Bruno collection format
      const conversionOptions = specConversionOptions(brunoConfig, collectionPath);
      const specAsCollection = openApiToBruno(specToUse, conversionOptions);

      // Find the spec item for this endpoint
      const specItem = findItemInCollection(specAsCollection.items || [], method, endpointPath)?.item || null;

      // Find the actual collection file for this endpoint
      let actualRequest = null;
      if (resetToSpec && pathname) {
        const requestFile = readCollectionRequestFile(collectionPath, pathname);
        if (!requestFile) {
          return { error: 'Request file is outside the collection' };
        }
        actualRequest = requestFile.request;
      } else {
        actualRequest = findRequestFileOnDisk(collectionPath, method.toUpperCase(), endpointPath)?.request || null;
      }

      // Transform to visual diff format (matching what VisualDiffViewer rendering components expect)
      // Components like VisualDiffUrlBar, VisualDiffParams, etc. read from data.request.*
      const transformToVisualFormat = (item) => {
        if (!item) return null;
        const req = item.request || item;
        const docs = item.docs || req.docs;
        // Strip query string from URL - params are shown in the separate Parameters section
        const urlWithoutQuery = (req.url || '').split('?')[0];

        // Normalize params/headers to only include fields relevant for comparison.
        // Different sources (openApiToBruno vs parseRequest) include different metadata
        // fields (uid, description) which cause false positives in isEqual comparisons.
        const normalizeParams = (params) => (params || []).map((p) => ({
          name: p.name,
          value: p.value,
          enabled: p.enabled !== false,
          type: p.type
        }));
        const normalizeHeaders = (headers) => (headers || []).map((h) => ({
          name: h.name,
          value: h.value,
          enabled: h.enabled !== false
        }));

        return {
          name: item.name || item.meta?.name,
          type: item.type,
          request: {
            method: req.method,
            url: urlWithoutQuery,
            params: normalizeParams(req.params),
            headers: normalizeHeaders(req.headers),
            body: req.body || {},
            auth: req.auth || {},
            vars: item.vars || req.vars || {},
            assertions: item.assertions || req.assertions || [],
            script: item.script || req.script || {},
            tests: item.tests || req.tests || '',
            docs: typeof docs === 'string' ? normalizeLineEndings(docs) : ''
          }
        };
      };

      // EXPECTED column = what sync, or Reset on a Collection Changes row, will
      // actually produce. For an endpoint that already exists in the collection,
      // that's the merged result, not the raw spec. New endpoints (no actualRequest)
      // have nothing to preserve, so show the spec as-is.
      // NOTE: actualRequest is the full parsed item (has a .request property),
      // matching the shape that mergeSpecIntoRequest expects as its first argument.
      let specItemForDisplay = specItem;
      if (specItem && actualRequest) {
        const mergeOptionsOf = mergeOptionsFor(collectionPath, brunoConfig, specToUse, { preserveValues: preserveValues || resetToSpec, conversionOptions, restoreSpecTypes: resetToSpec });
        const merged = mergeSpecIntoRequest(actualRequest, specItem, mergeOptionsOf(method, endpointPath));
        specItemForDisplay = { ...specItem, name: merged.name, request: merged.request };
      }

      return {
        error: null,
        // oldData = current collection state, newData = expected from sync
        oldData: transformToVisualFormat(actualRequest),
        newData: transformToVisualFormat(specItemForDisplay)
      };
    } catch (error) {
      console.error('Error getting endpoint diff data:', error);
      return { error: error.message };
    }
  });

  // Sync modes: 'spec-only' | 'reset' | 'sync' (default)
  ipcMain.handle('renderer:apply-openapi-sync', async (event, { collectionPath, addNewRequests, removeDeletedRequests, diff, localOnlyToRemove = [], driftedToReset = [], mode = 'sync', endpointDecisions = {}, preserveValues = true }) => {
    try {
      const { format, brunoConfig, collectionRoot } = loadBrunoConfig(collectionPath);
      const sourceUrl = brunoConfig?.openapi?.[0]?.sourceUrl;

      // Mode: spec-only - Just save the spec, don't touch collection
      if (mode === 'spec-only') {
        if (diff.newSpec && typeof diff.newSpec === 'object') {
          const specContent = diff.newSpecContent || JSON.stringify(diff.newSpec, null, 2);
          await saveOpenApiSpecFile({ collectionPath, content: specContent, sourceUrl });
        }

        // Update sync metadata
        if (brunoConfig.openapi?.[0]) {
          brunoConfig.openapi[0] = {
            ...brunoConfig.openapi[0],
            lastSyncDate: new Date().toISOString(),
            specHash: generateSpecHash(diff.newSpec)
          };
        }

        await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);

        return { success: true, mode: 'spec-only' };
      }

      // Mode: reset - Save spec and reset all endpoints to spec (preserve tests/scripts)
      if (mode === 'reset' && diff.newSpec) {
        const conversionOptions = specConversionOptions(brunoConfig, collectionPath);
        const { groupBy } = conversionOptions;
        const newCollection = openApiToBruno(diff.newSpec, conversionOptions);

        // Build map of spec items by endpoint ID
        const specItemsMap = buildSpecItemsMap(newCollection.items || []);

        // Find and update existing .bru files
        const findAndResetRequest = async (dirPath) => {
          if (!fs.existsSync(dirPath)) return;

          const files = fs.readdirSync(dirPath);
          for (const file of files) {
            const filePath = path.join(dirPath, file);
            const stats = fs.statSync(filePath);

            if (stats.isDirectory() && !RESERVED_FOLDER_NAMES.includes(file)) {
              await findAndResetRequest(filePath);
            } else if ((file.endsWith('.bru') || file.endsWith('.yml') || file.endsWith('.yaml'))
              && !isFolderOrCollectionFile(file, dirPath, collectionPath)) {
              try {
                const content = fs.readFileSync(filePath, 'utf8');
                const fileFormat = file.endsWith('.yml') || file.endsWith('.yaml') ? 'yml' : 'bru';
                const existingRequest = parseRequest(content, { format: fileFormat });

                if (existingRequest?.request) {
                  const method = existingRequest.request.method?.toUpperCase() || 'GET';
                  const urlPath = normalizeUrlPath(existingRequest.request.url);
                  const id = `${method}:${urlPath}`;

                  const specItem = specItemsMap.get(id);
                  if (specItem) {
                    const mergedRequest = mergeSpecIntoRequest(existingRequest, specItem, { fullReset: true });
                    const newContent = await stringifyRequestViaWorker(mergedRequest, { format: fileFormat });
                    await writeFile(filePath, newContent);

                    // Mark as processed
                    specItemsMap.delete(id);
                  }
                }
              } catch (err) {
                console.error(`Error resetting file ${filePath}:`, err);
              }
            }
          }
        };

        await findAndResetRequest(collectionPath);

        // Create missing endpoints from spec
        for (const [, specItem] of specItemsMap) {
          let targetFolder = collectionPath;
          if (specItem.folderName && groupBy === 'tags') {
            targetFolder = await ensureTagFolder(collectionPath, specItem.folderName, format);
          }

          const requestContent = await stringifyRequestViaWorker(specItem, { format });
          const filename = sanitizeName(getFilenameWithFormat(specItem, format));
          await writeFileUnique(targetFolder, filename.replace(/\.(bru|yml)$/, ''), format, requestContent);
        }

        // Save spec in original format
        const specContent = diff.newSpecContent || JSON.stringify(diff.newSpec, null, 2);
        await saveOpenApiSpecFile({ collectionPath, content: specContent, sourceUrl });

        // Update sync metadata
        if (brunoConfig.openapi?.[0]) {
          brunoConfig.openapi[0] = {
            ...brunoConfig.openapi[0],
            lastSyncDate: new Date().toISOString(),
            specHash: generateSpecHash(diff.newSpec)
          };
        }

        await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);

        return { success: true, mode: 'reset' };
      }

      // Mode: sync (default) — compute shared values once
      const conversionOptions = specConversionOptions(brunoConfig, collectionPath);
      const { groupBy } = conversionOptions;
      let newCollection;
      if (diff.newSpec) {
        try {
          newCollection = openApiToBruno(diff.newSpec, conversionOptions);
        } catch (err) {
          console.error('[OpenAPI Sync] Error converting spec:', err);
        }
      }
      const mergeOptionsOf = mergeOptionsFor(collectionPath, brunoConfig, diff.newSpec, { preserveValues, conversionOptions });
      const syncExistingFile = async (existingFile, newItem, endpoint) => {
        const mergedRequest = mergeSpecIntoRequest(existingFile.request, newItem, mergeOptionsOf(endpoint.method, endpoint.path));
        const content = await stringifyRequestViaWorker(mergedRequest, { format: existingFile.fileFormat });
        await writeFile(existingFile.filePath, content);
      };

      // Remove endpoints before adding new ones to avoid filename collisions
      // (e.g., when a path is renamed but the summary stays the same, both generate the same filename)
      if (removeDeletedRequests && diff.removed?.length > 0) {
        const findAndRemoveRequest = (dirPath) => {
          if (!fs.existsSync(dirPath)) return;

          const files = fs.readdirSync(dirPath);
          for (const file of files) {
            const filePath = path.join(dirPath, file);
            const stats = fs.statSync(filePath);

            if (stats.isDirectory() && !RESERVED_FOLDER_NAMES.includes(file)) {
              findAndRemoveRequest(filePath);
            } else if ((file.endsWith('.bru') || file.endsWith('.yml') || file.endsWith('.yaml'))
              && !isFolderOrCollectionFile(file, dirPath, collectionPath)) {
              try {
                const content = fs.readFileSync(filePath, 'utf8');
                const request = parseRequest(content, { format: file.endsWith('.yml') || file.endsWith('.yaml') ? 'yml' : 'bru' });

                if (request?.request) {
                  const method = request.request.method?.toUpperCase();
                  const url = normalizeUrlPath(request.request.url);

                  if (!isPathInsideCollection(filePath, collectionPath)) {
                    console.error(`[OpenAPI Sync] Path traversal blocked: ${filePath}`);
                  } else {
                    for (const removed of diff.removed) {
                      const removedPath = normalizeUrlPath(removed.path);
                      if (method === removed.method.toUpperCase() && url === removedPath) {
                        fs.unlinkSync(filePath);
                        break;
                      }
                    }
                  }
                }
              } catch (err) {
                console.error(`Error parsing file ${filePath}:`, err);
              }
            }
          }
        };

        findAndRemoveRequest(collectionPath);
      }

      // Remove local-only endpoints (endpoints in collection but not in spec)
      // Verify file content before deleting — the file may have been modified by the user
      // between the drift scan and sync execution, making the pre-computed filePath stale.
      if (localOnlyToRemove?.length > 0) {
        for (const endpoint of localOnlyToRemove) {
          if (endpoint.filePath) {
            const fullPath = path.resolve(collectionPath, endpoint.filePath);
            if (!isPathInsideCollection(fullPath, collectionPath)) {
              console.error(`[OpenAPI Sync] Path traversal blocked in localOnlyToRemove: ${endpoint.filePath}`);
              continue;
            }
            if (fs.existsSync(fullPath)) {
              try {
                const fileFormat = fullPath.endsWith('.yml') || fullPath.endsWith('.yaml') ? 'yml' : 'bru';
                const content = fs.readFileSync(fullPath, 'utf8');
                const parsed = parseRequest(content, { format: fileFormat });
                if (parsed?.request) {
                  const fileMethod = parsed.request.method?.toUpperCase();
                  const fileUrlPath = normalizeUrlPath(parsed.request.url);
                  if (fileMethod === endpoint.method && fileUrlPath === endpoint.path) {
                    fs.unlinkSync(fullPath);
                  }
                }
              } catch (err) {
                console.error(`[OpenAPI Sync] Error verifying file before removal ${endpoint.filePath}:`, err);
              }
            }
          }
        }
      }

      if (addNewRequests && diff.added?.length > 0 && newCollection) {
        for (const endpoint of diff.added) {
          const normalizedPath = normalizeUrlPath(endpoint.path);
          const result = findItemInCollection(newCollection.items, endpoint.method, endpoint.path);
          const newItem = result?.item;

          if (newItem) {
            // Check if endpoint already exists in collection (prevents overwriting user customizations)
            const existingFile = findRequestFileOnDisk(collectionPath, endpoint.method.toUpperCase(), normalizedPath);

            if (existingFile) {
              await syncExistingFile(existingFile, newItem, endpoint);
            } else {
              // Truly new — create file in the appropriate folder
              let targetFolder = collectionPath;
              if (result.folderName && groupBy === 'tags') {
                targetFolder = await ensureTagFolder(collectionPath, result.folderName, format);
              }

              const requestContent = await stringifyRequestViaWorker(newItem, { format });
              const filename = sanitizeName(getFilenameWithFormat(newItem, format));
              await writeFileUnique(targetFolder, filename.replace(/\.(bru|yml)$/, ''), format, requestContent);
            }
          }
        }
      }

      // Handle modified endpoints with conflict resolutions
      // endpointDecisions: { endpointId: 'keep-mine' | 'accept-incoming' }
      // Only apply changes for endpoints marked as 'accept-incoming' or not in decisions (default: apply)
      if (diff.modified?.length > 0 && newCollection) {
        for (const endpoint of diff.modified) {
          // Check if user chose to keep their version
          const endpointId = endpoint.id || `${endpoint.method.toUpperCase()}:${normalizeUrlPath(endpoint.path)}`;
          const decision = endpointDecisions[endpointId];
          if (decision === 'keep-mine') {
            continue;
          }

          // Apply incoming changes for this endpoint
          const normalizedPath = normalizeUrlPath(endpoint.path);
          const result = findItemInCollection(newCollection.items, endpoint.method, endpoint.path);
          const newItem = result?.item;
          const existingFile = findRequestFileOnDisk(collectionPath, endpoint.method.toUpperCase(), normalizedPath);

          if (newItem && existingFile) {
            await syncExistingFile(existingFile, newItem, endpoint);
          }
        }
      }

      // Handle drifted endpoints to reset (collection differs from stored spec)
      // These are endpoints where user chose 'accept-incoming' to reset to spec
      if (driftedToReset?.length > 0) {
        // Reuse newCollection if available, otherwise fall back to stored spec
        let driftCollection = newCollection;
        if (!driftCollection) {
          const applySpecEntry = getSpecEntryForUrl(collectionPath);
          const storedSpecPath = applySpecEntry ? path.join(getSpecsDir(), applySpecEntry.filename) : null;
          if (storedSpecPath && fs.existsSync(storedSpecPath)) {
            try {
              driftCollection = openApiToBruno(parseSpec(fs.readFileSync(storedSpecPath, 'utf8')), conversionOptions);
            } catch (err) {
              console.error('[OpenAPI Sync] Error converting stored spec for drift reset:', err);
            }
          }
        }

        if (driftCollection) {
          const specItemsMap = buildSpecItemsMap(driftCollection.items || []);

          for (const endpoint of driftedToReset) {
            const specItem = specItemsMap.get(endpoint.id);
            if (!specItem) {
              continue;
            }

            if (endpoint.filePath) {
              const fullPath = path.resolve(collectionPath, endpoint.filePath);
              if (!isPathInsideCollection(fullPath, collectionPath)) {
                console.error(`[OpenAPI Sync] Path traversal blocked in driftedToReset: ${endpoint.filePath}`);
                continue;
              }
              if (fs.existsSync(fullPath)) {
                try {
                  const fileFormat = fullPath.endsWith('.yml') || fullPath.endsWith('.yaml') ? 'yml' : 'bru';
                  const existingContent = fs.readFileSync(fullPath, 'utf8');
                  const existingRequest = parseRequest(existingContent, { format: fileFormat });
                  const mergedRequest = mergeSpecIntoRequest(existingRequest, specItem, { fullReset: true });
                  const content = await stringifyRequestViaWorker(mergedRequest, { format: fileFormat });
                  await writeFile(fullPath, content);
                } catch (err) {
                  console.error(`[OpenAPI Sync] Error resetting drifted endpoint ${endpoint.id}:`, err);
                }
              }
            }
          }
        }
      }

      // Save spec only if we have a valid spec
      if (diff.newSpec && typeof diff.newSpec === 'object') {
        const specContent = diff.newSpecContent || JSON.stringify(diff.newSpec, null, 2);
        await saveOpenApiSpecFile({ collectionPath, content: specContent, sourceUrl });
      }

      if (brunoConfig.openapi?.[0]) {
        const updated = {
          ...brunoConfig.openapi[0],
          lastSyncDate: new Date().toISOString()
        };
        // Only update specHash when we have a valid newSpec, otherwise preserve existing hash
        if (diff.newSpec) {
          updated.specHash = generateSpecHash(diff.newSpec);
        }
        brunoConfig.openapi[0] = updated;
      }

      await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);

      return { success: true };
    } catch (error) {
      console.error('Error applying OpenAPI sync:', error);
      throw error;
    }
  });

  // Update OpenAPI sync configuration (e.g., source URL)
  ipcMain.handle('renderer:update-openapi-sync-config', async (event, { collectionPath, config }) => {
    try {
      const { format, brunoConfig, collectionRoot } = loadBrunoConfig(collectionPath);

      // Merge new config into existing entry (allowlist keys only)
      const allowedKeys = ['sourceUrl', 'groupBy', 'authPlacement', 'requestNameSource', 'lastSyncDate', 'specHash'];
      const sanitizedConfig = {};
      for (const key of allowedKeys) {
        if (key in config) {
          sanitizedConfig[key] = config[key];
        }
      }

      // sourceUrl is required — it identifies which entry to create/update
      if (!sanitizedConfig.sourceUrl) {
        throw new Error('sourceUrl is required to update openapi sync config');
      }

      // Validate sourceUrl — reject protocol-based non-http(s) URLs (e.g. ftp://, file://)
      if (sanitizedConfig.sourceUrl.includes('://') && !isValidHttpUrl(sanitizedConfig.sourceUrl)) {
        throw new Error('Invalid URL: only http and https URLs are allowed');
      }

      // Resolve to absolute for consistent internal handling (saveBrunoConfig converts back to relative)
      sanitizedConfig.sourceUrl = resolveSourceUrl(collectionPath, sanitizedConfig.sourceUrl);

      assertAllowedValue(sanitizedConfig, 'authPlacement', AUTH_PLACEMENTS);
      assertAllowedValue(sanitizedConfig, 'requestNameSource', REQUEST_NAME_SOURCES);

      // Update or create the single openapi entry
      const existingEntry = brunoConfig.openapi?.[0];
      brunoConfig.openapi = [existingEntry ? { ...existingEntry, ...sanitizedConfig } : sanitizedConfig];

      // Save updated config
      await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);

      return { success: true };
    } catch (error) {
      console.error('Error updating OpenAPI sync config:', error);
      throw error;
    }
  });

  // Save OpenAPI spec file and update sync metadata (used by both connect and import flows)
  ipcMain.handle('renderer:save-openapi-spec', async (event, { collectionPath, specContent }) => {
    try {
      await saveSpecAndUpdateMetadata({ collectionPath, specContent });
      return { success: true };
    } catch (error) {
      console.error('Error saving OpenAPI spec file:', error);
      throw error;
    }
  });

  // Fetch OpenAPI spec content from a remote URL or local file path
  ipcMain.handle('renderer:fetch-openapi-spec', async (event, {
    collectionUid, collectionPath, sourceUrl, environmentContext
  }) => {
    try {
      const result = await fetchSpecFromSource({ collectionUid, collectionPath, sourceUrl, environmentContext });
      if (result.error) return { error: result.error, errorCode: result.errorCode };
      if (!isValidOpenApiSpec(result.spec)) {
        const error = result.spec?.swagger
          ? 'Swagger 2.0 is not supported. Please convert your spec to OpenAPI 3.x.'
          : 'The source does not contain a valid OpenAPI 3.x specification';
        return { error };
      }
      return { content: result.content };
    } catch (error) {
      return { error: error.message || 'Failed to fetch spec' };
    }
  });

  // Read stored OpenAPI spec file from AppData
  ipcMain.handle('renderer:read-openapi-spec', async (event, { collectionPath }) => {
    try {
      const entry = getSpecEntryForUrl(collectionPath);
      if (!entry) return { error: 'Spec file not found' };
      const specPath = path.join(getSpecsDir(), entry.filename);
      if (!fs.existsSync(specPath)) return { error: 'Spec file not found' };
      return { content: fs.readFileSync(specPath, 'utf8') };
    } catch (error) {
      return { error: error.message || 'Failed to read spec file' };
    }
  });

  // Remove OpenAPI sync configuration (disconnect sync)
  ipcMain.handle('renderer:remove-openapi-sync-config', async (event, { collectionPath, deleteSpecFile = false }) => {
    try {
      const { format, brunoConfig, collectionRoot } = loadBrunoConfig(collectionPath);

      // Remove openapi config
      delete brunoConfig.openapi;
      await saveBrunoConfig(collectionPath, format, brunoConfig, collectionRoot);

      // Remove spec file and metadata for this collection
      const meta = loadSpecMetadata();
      const entry = (meta[collectionPath] || [])[0];
      if (entry && deleteSpecFile) {
        const specPath = path.join(getSpecsDir(), entry.filename);
        if (fs.existsSync(specPath)) fs.unlinkSync(specPath);
      }
      delete meta[collectionPath];
      saveSpecMetadata(meta);
      forgetSource(collectionPath);

      return { success: true };
    } catch (error) {
      console.error('Error removing OpenAPI sync config:', error);
      throw error;
    }
  });

  // Add missing endpoints to collection (from stored spec)
  ipcMain.handle('renderer:add-missing-endpoints', async (event, { collectionPath, endpoints }) => {
    try {
      const { format, brunoConfig } = loadBrunoConfig(collectionPath);
      const groupBy = brunoConfig?.openapi?.[0]?.groupBy || 'tags';
      const specCollection = loadStoredSpecCollection(collectionPath, brunoConfig);

      let addedCount = 0;
      for (const endpoint of endpoints) {
        const result = findItemInCollection(specCollection.items, endpoint.method, endpoint.path);

        if (result) {
          const { item: specItem, folderName } = result;
          let targetFolder = collectionPath;

          // Use folder name from spec collection structure
          if (folderName && groupBy === 'tags') {
            targetFolder = await ensureTagFolder(collectionPath, folderName, format);
          }

          const requestContent = await stringifyRequestViaWorker(specItem, { format });
          const filename = sanitizeName(getFilenameWithFormat(specItem, format));
          await writeFileUnique(targetFolder, filename.replace(/\.(bru|yml)$/, ''), format, requestContent);
          addedCount++;
        }
      }

      return { success: true, addedCount };
    } catch (error) {
      console.error('Error adding missing endpoints:', error);
      throw error;
    }
  });

  // Reset modified endpoints to match the spec
  ipcMain.handle('renderer:reset-endpoints-to-spec', async (event, { collectionPath, endpoints, fullReset = false }) => {
    try {
      const { brunoConfig } = loadBrunoConfig(collectionPath);
      const specCollection = loadStoredSpecCollection(collectionPath, brunoConfig);
      const mergeOptionsOf = fullReset
        ? () => ({ fullReset: true })
        : mergeOptionsFor(collectionPath, brunoConfig, loadStoredSpecIfAny(collectionPath, brunoConfig), {
            preserveValues: true,
            conversionOptions: specConversionOptions(brunoConfig, collectionPath),
            restoreSpecTypes: true
          });

      let resetCount = 0;
      for (const endpoint of endpoints) {
        // Find the spec version of this endpoint
        const specItem = findItemInCollection(specCollection.items, endpoint.method, endpoint.path)?.item;

        if (specItem && endpoint.pathname) {
          try {
            const requestFile = readCollectionRequestFile(collectionPath, endpoint.pathname);
            if (!requestFile) {
              console.error(`[OpenAPI Sync] Path traversal blocked in reset-endpoints: ${endpoint.pathname}`);
              continue;
            }
            const mergedRequest = mergeSpecIntoRequest(requestFile.request, specItem, mergeOptionsOf(endpoint.method, endpoint.path));
            const requestContent = await stringifyRequestViaWorker(mergedRequest, { format: requestFile.format });
            await writeFile(endpoint.pathname, requestContent);
            resetCount++;
          } catch (err) {
            console.error(`[OpenAPI Sync] Error resetting endpoint ${endpoint.pathname}:`, err);
          }
        }
      }

      return { success: true, resetCount };
    } catch (error) {
      console.error('Error resetting endpoints to spec:', error);
      throw error;
    }
  });

  // Delete endpoints from collection
  ipcMain.handle('renderer:delete-endpoints', async (event, { collectionPath, endpoints }) => {
    try {
      let deletedCount = 0;

      for (const endpoint of endpoints) {
        if (endpoint.pathname && fs.existsSync(endpoint.pathname)) {
          if (!isPathInsideCollection(endpoint.pathname, collectionPath)) {
            console.error(`[OpenAPI Sync] Path traversal blocked in delete-endpoints: ${endpoint.pathname}`);
            continue;
          }
          fs.unlinkSync(endpoint.pathname);
          deletedCount++;
        }
      }

      return { success: true, deletedCount };
    } catch (error) {
      console.error('Error deleting endpoints:', error);
      throw error;
    }
  });
};

module.exports = registerOpenAPISyncIpc;
module.exports.saveSpecAndUpdateMetadata = saveSpecAndUpdateMetadata;
module.exports.cleanupSpecFilesForCollection = cleanupSpecFilesForCollection;
module.exports.sourceApprovalArgs = sourceApprovalArgs;

/* istanbul ignore next */
if (process.env.NODE_ENV === 'test') {
  module.exports._test = {
    maskJsonInterpolations,
    unmaskJsonInterpolations,
    mergeJsonValues,
    mergeJsonBody,
    mergeFieldListPreserving,
    mergeAuth,
    mergeBody,
    mergeSpecIntoRequest,
    declaredBodyOf,
    fetchSpecFromSource,
    compareRequestFields,
    changedNameAndDocs,
    nameAndDocsFromSpec,
    specConversionOptions,
    ensureTagFolder
  };
}
