const { get, each, find, isString, filter } = require('lodash');
const fs = require('fs');
const { getRequestUid, getExampleUid } = require('../cache/requestUids');
const { uuid } = require('./common');
const { posixifyPath } = require('./filesystem');
const os = require('os');
const { preferencesUtil } = require('../store/preferences');
const path = require('path');
const { DEFAULT_COLLECTION_FORMAT } = require('@usebruno/filestore');
const { parseValueByDataType } = require('@usebruno/common/utils');
const { GRPC_SCRIPT_KEYS, getEffectiveTags, getFolderTags, getOwnTags, normalizeLineEndings } = require('@usebruno/common');

/**
 * Returns the variable's runtime value with datatype-driven coercion applied.
 * The shared `parseValueByDataType` from `@usebruno/common/utils` honors
 * draft dataType changes — e.g. a user picking `@number` on a "42" string
 * via the UI takes effect at request-execution time without requiring a save.
 */
const resolveTypedValue = (v) => parseValueByDataType(v.value, v.dataType);

const FORMAT_CONFIG = {
  yml: { ext: '.yml', collectionFile: 'opencollection.yml', folderFile: 'folder.yml' },
  bru: { ext: '.bru', collectionFile: 'collection.bru', folderFile: 'folder.bru' }
};

const mergeHeaders = (collection, request, requestTreePath, options = {}) => {
  const { includeDisabledHeaders = false } = options;
  let headers = new Map();
  let disabledHeaders = new Map();

  let collectionHeaders = collection?.draft?.root ? get(collection, 'draft.root.request.headers', []) : get(collection, 'root.request.headers', []);
  collectionHeaders.forEach((header) => {
    if (header.enabled) {
      if (header?.name?.toLowerCase?.() === 'content-type') {
        headers.set('content-type', header.value);
      } else {
        headers.set(header.name, header.value);
      }
    } else if (header.name?.length > 0) {
      disabledHeaders.set(header.name, header.value);
    }
  });

  for (let i of requestTreePath) {
    if (i.type === 'folder') {
      const folderRoot = i?.draft || i?.root;
      let _headers = get(folderRoot, 'request.headers', []);
      _headers.forEach((header) => {
        if (header.enabled) {
          if (header.name.toLowerCase() === 'content-type') {
            headers.set('content-type', header.value);
          } else {
            headers.set(header.name, header.value);
          }
        } else if (header.name?.length > 0) {
          disabledHeaders.set(header.name, header.value);
        }
      });
    } else {
      const _headers = i?.draft ? get(i, 'draft.request.headers', []) : get(i, 'request.headers', []);
      _headers.forEach((header) => {
        if (header.enabled) {
          if (header.name.toLowerCase() === 'content-type') {
            headers.set('content-type', header.value);
          } else {
            headers.set(header.name, header.value);
          }
        } else if (header.name?.length > 0) {
          disabledHeaders.set(header.name, header.value);
        }
      });
    }
  }

  request.headers = [
    ...Array.from(headers, ([name, value]) => ({ name, value, enabled: true })),
    ...(includeDisabledHeaders ? Array.from(disabledHeaders, ([name, value]) => ({ name, value, enabled: false })) : [])
  ];
};

/**
 * Collects URL query params inherited from the collection root and the folders on the
 * request's tree path, honoring the same precedence as mergeHeaders: the collection
 * root applies first, then each folder from outermost to innermost, so a nearer
 * definition wins. A disabled entry suppresses the name for everything below it.
 * Only `type: 'query'` (or untyped) entries are considered; path params never inherit.
 * Returns an ordered array of { name, value } for the names that survive as enabled.
 */
const getInheritedQueryParams = (collection, requestTreePath = []) => {
  const merged = new Map(); // name -> { name, value } | null (null = suppressed by a disabled entry)
  const collect = (params) => {
    each(params, (param) => {
      if (!param || (param.type && param.type !== 'query')) {
        return;
      }
      const name = param.name;
      if (typeof name !== 'string' || !name.length) {
        return;
      }
      if (param.enabled === false) {
        merged.set(name, null);
      } else {
        merged.set(name, { name, value: param.value ?? '' });
      }
    });
  };

  const collectionRoot = collection?.draft?.root ? get(collection, 'draft.root', {}) : get(collection, 'root', {});
  collect(get(collectionRoot, 'request.params', []));

  each(requestTreePath, (node) => {
    if (!node || node.type !== 'folder') {
      return;
    }
    const folderRoot = node?.draft || node?.root;
    collect(get(folderRoot, 'request.params', []));
  });

  return [...merged.values()].filter(Boolean);
};

/**
 * Appends inherited query params to the request URL. A name the request defines itself
 * always wins: request-level entries are folded into the URL string by the caller (both
 * the app and the CLI do this), and anything in request.params — enabled or explicitly
 * disabled — suppresses the inherited entry of the same name.
 * Inherited values are appended unencoded, exactly like request-level params, so
 * {{variables}} in them still interpolate at send time.
 */
// Twinned with the same helpers in the other two packages:
// packages/bruno-cli/src/utils/collection.js,
// packages/bruno-electron/src/utils/collection.js,
// packages/bruno-app/src/utils/collections/index.js.
// Intentionally duplicated per the repo's app/cli twin convention (neither the
// app nor the CLI can import the other's utils).
// Keep all three copies behaviorally identical; fix bugs in all three.
const applyInheritedQueryParams = (url, inheritedParams, requestParams = []) => {
  if (typeof url !== 'string' || !url.length || !Array.isArray(inheritedParams) || !inheritedParams.length) {
    return url;
  }

  const requestNames = new Set();
  each(requestParams, (param) => {
    if (param && (!param.type || param.type === 'query') && typeof param.name === 'string' && param.name.length) {
      requestNames.add(param.name);
    }
  });

  // A `?` inside the `#` fragment is not a query string: split the fragment
  // off first so fragment params are neither parsed as request params nor
  // corrupted by insertion.
  const hashIndex = url.indexOf('#');
  const base = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? '' : url.slice(hashIndex);
  const queryIndex = base.indexOf('?');
  if (queryIndex !== -1) {
    each(base.slice(queryIndex + 1).split('&'), (pair) => {
      const rawName = pair.split('=')[0];
      if (!rawName) {
        return;
      }
      requestNames.add(rawName);
      try {
        const decoded = decodeURIComponent(rawName);
        if (decoded !== rawName) {
          requestNames.add(decoded);
        }
      } catch (e) {
        // malformed escape sequences stay as-is
      }
    });
  }

  const toAppend = inheritedParams.filter((param) => param && param.name && !requestNames.has(param.name));
  if (!toAppend.length) {
    return url;
  }

  const query = toAppend.map((param) => `${param.name}=${param.value ?? ''}`).join('&');
  const separator = queryIndex === -1 ? '?' : base.endsWith('?') || base.endsWith('&') ? '' : '&';
  return base + separator + query + fragment;
};

const mergeVars = (collection, request, requestTreePath = []) => {
  let reqVars = new Map();
  const collectionRoot = collection?.draft?.root || collection?.root || {};
  let collectionRequestVars = get(collectionRoot, 'request.vars.req', []);
  let collectionVariables = {};
  collectionRequestVars.forEach((_var) => {
    if (_var.enabled) {
      const typed = resolveTypedValue(_var);
      reqVars.set(_var.name, typed);
      collectionVariables[_var.name] = typed;
    }
  });
  let folderVariables = {};
  let requestVariables = {};
  for (let i of requestTreePath) {
    if (i.type === 'folder') {
      const folderRoot = i?.draft || i?.root;
      let vars = get(folderRoot, 'request.vars.req', []);
      vars.forEach((_var) => {
        if (_var.enabled) {
          const typed = resolveTypedValue(_var);
          reqVars.set(_var.name, typed);
          folderVariables[_var.name] = typed;
        }
      });
    } else {
      const vars = i?.draft ? get(i, 'draft.request.vars.req', []) : get(i, 'request.vars.req', []);
      vars.forEach((_var) => {
        if (_var.enabled) {
          const typed = resolveTypedValue(_var);
          reqVars.set(_var.name, typed);
          requestVariables[_var.name] = typed;
        }
      });
    }
  }

  request.collectionVariables = collectionVariables;
  request.folderVariables = folderVariables;
  request.requestVariables = requestVariables;

  if (request?.vars) {
    request.vars.req = Array.from(reqVars, ([name, value]) => ({
      name,
      value,
      enabled: true,
      type: 'request'
    }));
  }

  let resVars = new Map();
  let collectionResponseVars = get(collectionRoot, 'request.vars.res', []);
  collectionResponseVars.forEach((_var) => {
    if (_var.enabled) {
      resVars.set(_var.name, resolveTypedValue(_var));
    }
  });
  for (let i of requestTreePath) {
    if (i.type === 'folder') {
      const folderRoot = i?.draft || i?.root;
      let vars = get(folderRoot, 'request.vars.res', []);
      vars.forEach((_var) => {
        if (_var.enabled) {
          resVars.set(_var.name, resolveTypedValue(_var));
        }
      });
    } else {
      const vars = i?.draft ? get(i, 'draft.request.vars.res', []) : get(i, 'request.vars.res', []);
      vars.forEach((_var) => {
        if (_var.enabled) {
          resVars.set(_var.name, resolveTypedValue(_var));
        }
      });
    }
  }

  if (request?.vars) {
    request.vars.res = Array.from(resVars, ([name, value]) => ({
      name,
      value,
      enabled: true,
      type: 'response'
    }));
  }
};

// __bruSetScope must stay on the IIFE opener line so wrapAndJoinScripts' line
// counts (and stack-trace mapping) are unaffected.
const wrapScriptInClosure = (script, scopeInfo = null, sourcePaths = null) => {
  if (!script || script.trim() === '') {
    return '';
  }

  const normalizedScript = normalizeLineEndings(script);

  // Wrap script in async IIFE to create isolated scope
  // This prevents variable re-declaration errors and allows early returns
  // to only affect the current script segment
  const scopeSetter = scopeInfo
    ? ` __bruSetScope(${JSON.stringify(scopeInfo)});`
    : '';
  const dirnameParam = sourcePaths?.dirname != null ? JSON.stringify(sourcePaths.dirname) : 'undefined';
  const filenameParam = sourcePaths?.filename != null ? JSON.stringify(sourcePaths.filename) : 'undefined';
  return `await (async (__dirname, __filename) => {${scopeSetter}
${normalizedScript}
})(${dirnameParam}, ${filenameParam});`;
};

/**
 * Wraps each script segment in an async IIFE, joins them with double newlines,
 * and records the line range of the "request" segment for stack-trace mapping.
 *
 * @param {string[]} scripts - Script segments in order (e.g. collection, folders, request).
 * @param {number} requestIndex - Index in scripts of the request-level segment.
 * @param {object} [opts]
 * @param {Array|null} [opts.segmentSources] - Source file info per non-request segment.
 * @param {object|null} [opts.requestSegmentSource] - Source file info for the request segment.
 * @param {string|null} [opts.collectionPath] - Collection dir; used as the __dirname fallback.
 * @returns {{ code: string, metadata: { requestStartLine: number, requestEndLine: number, segments?: object[] } | null }}
 *
 * @example
 * ** Input **
 * const scripts = ['let col = 1;', 'let fold = 2;', 'let req = 3;'];
 * const requestIndex = 2;
 * const opts = {
 *   segmentSources: [
 *     { type: 'collection', displayPath: 'collection.bru', filePath: '/c/collection.bru' },
 *     { type: 'folder',     displayPath: 'f/folder.bru',   filePath: '/c/f/folder.bru' },
 *     null // request segment: sourced via requestSegmentSource
 *   ],
 *   requestSegmentSource: { type: 'request', displayPath: 'f/get.bru', filePath: '/c/f/get.bru' },
 *   collectionPath: '/c'
 * };
 *
 * ** Output **
 * {
 *   code:
 *       'await (async (__dirname, __filename) => { __bruSetScope({...collection});\n' // line 1
 *      + 'let col = 1;\n'                                                              // line 2
 *      + '})("/c","/c/collection.bru");\n'                                             // line 3
 *      + '\n'                                                                          // line 4 (blank separator)
 *      + 'await (async (__dirname, __filename) => { __bruSetScope({...folder});\n'     // line 5
 *      + 'let fold = 2;\n'                                                             // line 6
 *      + '})("/c/f","/c/f/folder.bru");\n'                                             // line 7
 *      + '\n'                                                                          // line 8 (blank separator)
 *      + 'await (async (__dirname, __filename) => { __bruSetScope({...request});\n'    // line 9
 *      + 'let req = 3;\n'                                                              // line 10
 *      + '})("/c/f","/c/f/get.bru");',                                                 // line 11
 *   metadata: {
 *      requestStartLine: 9,
 *      requestEndLine: 11,
 *     segments: [
 *       { startLine: 1, endLine: 3, type: 'collection', displayPath: 'collection.bru', filePath: '/c/collection.bru' },
 *       { startLine: 5, endLine: 7, type: 'folder',     displayPath: 'f/folder.bru',   filePath: '/c/f/folder.bru' }
 *     ]
 *   }
 * }
 */
const wrapAndJoinScripts = (scripts, requestIndex, { segmentSources = null, requestSegmentSource = null, collectionPath = null } = {}) => {
  const buildScopeInfo = (i) => {
    if (i === requestIndex && requestSegmentSource?.displayPath) {
      return { type: 'request', sourceFile: requestSegmentSource.displayPath };
    }
    const seg = segmentSources?.[i];
    if (!seg?.type || !seg?.displayPath) return null;
    return { type: seg.type, sourceFile: seg.displayPath };
  };

  const buildSourcePaths = (i) => {
    const filePath = i === requestIndex
      ? requestSegmentSource?.filePath
      : segmentSources?.[i]?.filePath;
    if (filePath) return { dirname: path.dirname(filePath), filename: filePath };
    // No source file, anchor __dirname to the collection dir; no honest __filename to name.
    if (collectionPath) return { dirname: collectionPath, filename: null };
    return null;
  };

  const wrapped = scripts.map((s, i) => wrapScriptInClosure(s, buildScopeInfo(i), buildSourcePaths(i)));
  const code = wrapped.filter(Boolean).join('\n\n');

  let offset = 0;
  let metadata = null;
  const segments = [];

  for (let i = 0; i < scripts.length; i++) {
    if (!wrapped[i]) continue;
    const lineCount = wrapped[i].split('\n').length;
    const startLine = offset + 1;
    const endLine = offset + lineCount;

    if (i === requestIndex) {
      metadata = { requestStartLine: startLine, requestEndLine: endLine };
    }

    if (segmentSources?.[i]) {
      segments.push({ startLine, endLine, ...segmentSources[i] });
    }

    offset += lineCount + 1;
  }

  // Request-level script was empty, but collection/folder scripts produced code.
  // Use a zero line range to prevent stack traces from mapping to the request file.
  if (!metadata && code) {
    metadata = { requestStartLine: 0, requestEndLine: 0 };
  }

  if (metadata && segments.length > 0) {
    metadata.segments = segments;
  }

  return { code, metadata };
};

const mergeScripts = (collection, request, requestTreePath, scriptFlow) => {
  const collectionRoot = collection?.draft?.root || collection?.root || {};
  let collectionPreReqScript = get(collectionRoot, 'request.script.req', '');
  let collectionPostResScript = get(collectionRoot, 'request.script.res', '');
  let collectionTests = get(collectionRoot, 'request.tests', '');

  // Build source file info for error trace mapping
  const format = collection.format || 'bru';
  const config = FORMAT_CONFIG[format];
  const collectionSource = {
    type: 'collection',
    filePath: path.join(collection.pathname, config.collectionFile),
    displayPath: config.collectionFile
  };

  const requestItem = requestTreePath?.[requestTreePath.length - 1];
  const requestPathname = request?.pathname || requestItem?.pathname;
  const requestSegmentSource = requestPathname
    ? {
        filePath: requestPathname,
        ...(collection?.pathname
          ? { displayPath: posixifyPath(path.relative(collection.pathname, requestPathname)) }
          : {})
      }
    : null;

  const withContent = (source, script) =>
    script?.trim() ? { ...source, scriptContent: script } : source;

  let combinedPreReqScript = [];
  let combinedPreReqSources = [];
  let combinedPostResScript = [];
  let combinedPostResSources = [];
  let combinedTests = [];
  let combinedTestsSources = [];

  for (let i of requestTreePath) {
    if (i.type === 'folder') {
      const folderRoot = i?.draft || i?.root;
      const folderSource = {
        type: 'folder',
        filePath: path.join(i.pathname, config.folderFile),
        displayPath: posixifyPath(path.relative(collection.pathname, path.join(i.pathname, config.folderFile)))
      };

      let preReqScript = get(folderRoot, 'request.script.req', '');
      if (preReqScript && preReqScript.trim() !== '') {
        combinedPreReqScript.push(preReqScript);
        combinedPreReqSources.push(withContent(folderSource, preReqScript));
      }

      let postResScript = get(folderRoot, 'request.script.res', '');
      if (postResScript && postResScript.trim() !== '') {
        combinedPostResScript.push(postResScript);
        combinedPostResSources.push(withContent(folderSource, postResScript));
      }

      let tests = get(folderRoot, 'request.tests', '');
      if (tests && tests?.trim?.() !== '') {
        combinedTests.push(tests);
        combinedTestsSources.push(withContent(folderSource, tests));
      }
    }
  }

  // Capture original request script content before overwriting with combined code
  const originalPreReqScript = request?.script?.req || '';
  const originalPostResScript = request?.script?.res || '';
  const originalTests = request?.tests || '';

  // Wrap scripts, join them, and annotate metadata with the original request script content.
  // Returns { code, metadata } where metadata.requestScriptContent is set.
  const buildCombinedScript = (scripts, requestIndex, sources, originalScript) => {
    const result = wrapAndJoinScripts(scripts, requestIndex, {
      segmentSources: sources,
      requestSegmentSource,
      collectionPath: collection?.pathname ?? null
    });
    if (result.metadata) {
      result.metadata.requestScriptContent = originalScript;
    }
    return result;
  };

  // Wrap each script segment in its own closure and join them
  // This allows each script to run separately with its own scope,
  // preventing variable re-declaration errors and allowing early returns
  // to only affect that specific script segment
  const collectionPreReqSource = withContent(collectionSource, collectionPreReqScript);
  const preReqScripts = [
    collectionPreReqScript,
    ...combinedPreReqScript,
    originalPreReqScript
  ];
  const preReqSources = [collectionPreReqSource, ...combinedPreReqSources, null];
  const preReq = buildCombinedScript(preReqScripts, preReqScripts.length - 1, preReqSources, originalPreReqScript);
  request.script.req = preReq.code;
  request.script.reqMetadata = preReq.metadata;

  // Handle post-response scripts based on scriptFlow
  const collectionPostResSource = withContent(collectionSource, collectionPostResScript);
  if (scriptFlow === 'sequential') {
    const postResScripts = [
      collectionPostResScript,
      ...combinedPostResScript,
      originalPostResScript
    ];
    const postResSources = [collectionPostResSource, ...combinedPostResSources, null];
    const postRes = buildCombinedScript(postResScripts, postResScripts.length - 1, postResSources, originalPostResScript);
    request.script.res = postRes.code;
    request.script.resMetadata = postRes.metadata;
  } else {
    // Reverse order for non-sequential flow
    const postResScripts = [
      originalPostResScript,
      ...[...combinedPostResScript].reverse(),
      collectionPostResScript
    ];
    const postResSources = [null, ...[...combinedPostResSources].reverse(), collectionPostResSource];
    const postRes = buildCombinedScript(postResScripts, 0, postResSources, originalPostResScript);
    request.script.res = postRes.code;
    request.script.resMetadata = postRes.metadata;
  }

  // TODO: Provide Collection/Folder scripts to 'buildCombinedScript' once available
  // Including now to provide stack trace on error
  for (const hook of GRPC_SCRIPT_KEYS) {
    const hookScript = get(request, `script.${hook}`, '');
    if (!hookScript || hookScript.trim() === '') {
      continue;
    }

    const combined = buildCombinedScript([hookScript], 0, [null], hookScript);
    request.script[hook] = combined.code;
    request.script[`${hook}Metadata`] = combined.metadata;
  }

  // Handle tests based on scriptFlow
  const collectionTestsSource = withContent(collectionSource, collectionTests);
  if (scriptFlow === 'sequential') {
    const testScripts = [
      collectionTests,
      ...combinedTests,
      originalTests
    ];
    const testSources = [collectionTestsSource, ...combinedTestsSources, null];
    const tests = buildCombinedScript(testScripts, testScripts.length - 1, testSources, originalTests);
    request.tests = tests.code;
    request.testsMetadata = tests.metadata;
  } else {
    // Reverse order for non-sequential flow
    const testScripts = [
      originalTests,
      ...[...combinedTests].reverse(),
      collectionTests
    ];
    const testSources = [null, ...[...combinedTestsSources].reverse(), collectionTestsSource];
    const tests = buildCombinedScript(testScripts, 0, testSources, originalTests);
    request.tests = tests.code;
    request.testsMetadata = tests.metadata;
  }
};

const flattenItems = (items = []) => {
  const flattenedItems = [];

  const flatten = (itms, flattened) => {
    each(itms, (i) => {
      flattened.push(i);

      if (i.items && i.items.length) {
        flatten(i.items, flattened);
      }
    });
  };

  flatten(items, flattenedItems);

  return flattenedItems;
};

const findItem = (items = [], itemUid) => {
  return find(items, (i) => i.uid === itemUid);
};

const findItemInCollection = (collection, itemUid) => {
  let flattenedItems = flattenItems(collection.items);

  return findItem(flattenedItems, itemUid);
};

const findParentItemInCollection = (collection, itemUid) => {
  let flattenedItems = flattenItems(collection.items);

  return find(flattenedItems, (item) => {
    return item.items && find(item.items, (i) => i.uid === itemUid);
  });
};

const findParentItemInCollectionByPathname = (collection, pathname) => {
  let flattenedItems = flattenItems(collection.items);

  return find(flattenedItems, (item) => {
    return item.items && find(item.items, (i) => i.pathname === pathname);
  });
};

const getTreePathFromCollectionToItem = (collection, _item) => {
  let path = [];
  let item = findItemInCollection(collection, _item.uid);
  while (item) {
    path.unshift(item);
    item = findParentItemInCollection(collection, item.uid);
  }
  return path;
};

const parseBruFileMeta = (data) => {
  try {
    const metaRegex = /meta\s*{\s*([\s\S]*?)\s*}/;
    const match = data?.match?.(metaRegex);
    if (match) {
      const metaContent = match[1].trim();
      const lines = metaContent.replace(/\r\n/g, '\n').split('\n');
      const metaJson = {};
      lines.forEach((line) => {
        const [key, value] = line.split(':').map((str) => str.trim());
        if (key && value) {
          metaJson[key] = isNaN(value) ? value : Number(value);
        }
      });

      // Transform to the format expected by bruno-app
      let requestType = metaJson.type;
      if (requestType === 'http') {
        requestType = 'http-request';
      } else if (requestType === 'graphql') {
        requestType = 'graphql-request';
      } else {
        requestType = 'http-request';
      }

      const sequence = metaJson.seq;
      const transformedJson = {
        type: requestType,
        name: metaJson.name,
        seq: !isNaN(sequence) ? Number(sequence) : 1,
        settings: {},
        tags: metaJson.tags || [],
        request: {
          method: '',
          url: '',
          params: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'none' },
          script: {},
          vars: {},
          assertions: [],
          tests: '',
          docs: ''
        }
      };

      return transformedJson;
    } else {
      console.log('No "meta" block found in the file.');
      return null;
    }
  } catch (err) {
    console.error('Error reading file:', err);
    return null;
  }
};

// Parse YML file meta information
const parseYmlFileMeta = (data) => {
  try {
    const yaml = require('js-yaml');
    const parsed = yaml.load(data);

    if (!parsed || !parsed.info) {
      console.log('No "info" section found in YAML file.');
      return null;
    }

    const metaJson = parsed.info;

    // Transform to the format expected by bruno-app
    let requestType = metaJson.type;
    const typeMap = {
      http: 'http-request',
      graphql: 'graphql-request',
      grpc: 'grpc-request',
      ws: 'ws-request',
      websocket: 'ws-request'
    };
    requestType = typeMap[requestType] || 'http-request';

    const sequence = metaJson.seq;
    const transformedJson = {
      type: requestType,
      name: metaJson.name,
      seq: !isNaN(sequence) ? Number(sequence) : 1,
      settings: {},
      tags: metaJson.tags || [],
      request: {
        method: '',
        url: '',
        params: [],
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' },
        script: {},
        vars: {},
        assertions: [],
        tests: '',
        docs: ''
      }
    };

    return transformedJson;
  } catch (err) {
    console.error('Error parsing YAML file meta:', err);
    return null;
  }
};

// Format-aware meta parsing function
const parseFileMeta = (data, format = DEFAULT_COLLECTION_FORMAT) => {
  if (format === 'yml') {
    return parseYmlFileMeta(data);
  } else {
    return parseBruFileMeta(data);
  }
};

const hydrateRequestWithUuid = (request, pathname) => {
  request.uid = getRequestUid(pathname);
  const prefix = path.join(os.tmpdir(), 'bruno-');
  request.isTransient = pathname.startsWith(prefix);

  const params = get(request, 'request.params', []);
  const headers = get(request, 'request.headers', []);
  const requestVars = get(request, 'request.vars.req', []);
  const responseVars = get(request, 'request.vars.res', []);
  const assertions = get(request, 'request.assertions', []);
  const bodyFormUrlEncoded = get(request, 'request.body.formUrlEncoded', []);
  const bodyMultipartForm = get(request, 'request.body.multipartForm', []);
  const file = get(request, 'request.body.file', []);
  const examples = get(request, 'examples', []);

  params.forEach((param) => (param.uid = uuid()));
  headers.forEach((header) => (header.uid = uuid()));
  requestVars.forEach((variable) => (variable.uid = uuid()));
  responseVars.forEach((variable) => (variable.uid = uuid()));
  assertions.forEach((assertion) => (assertion.uid = uuid()));
  bodyFormUrlEncoded.forEach((param) => (param.uid = uuid()));
  bodyMultipartForm.forEach((param) => (param.uid = uuid()));
  file.forEach((param) => (param.uid = uuid()));
  const wsMessages = get(request, 'request.body.ws', []);
  wsMessages.forEach((msg) => (msg.uid = uuid()));
  examples.forEach((example, eIndex) => {
    example.uid = getExampleUid(pathname, eIndex);
    example.itemUid = request.uid;
    const params = get(example, 'request.params', []);
    const headers = get(example, 'request.headers', []);
    const responseHeaders = get(example, 'response.headers', []);
    const bodyMultipartForm = get(example, 'request.body.multipartForm', []);
    const bodyFormUrlEncoded = get(example, 'request.body.formUrlEncoded', []);
    const file = get(example, 'request.body.file', []);
    params.forEach((param) => (param.uid = uuid()));
    headers.forEach((header) => (header.uid = uuid()));
    responseHeaders.forEach((header) => (header.uid = uuid()));
    bodyMultipartForm.forEach((param) => (param.uid = uuid()));
    bodyFormUrlEncoded.forEach((param) => (param.uid = uuid()));
    file.forEach((param) => (param.uid = uuid()));
  });

  return request;
};

const findItemByPathname = (items = [], pathname) => {
  return find(items, (i) => i.pathname === pathname);
};

const findItemInCollectionByPathname = (collection, pathname) => {
  let flattenedItems = flattenItems(collection.items);

  return findItemByPathname(flattenedItems, pathname);
};

const replaceTabsWithSpaces = (str, numSpaces = 2) => {
  if (!str || !str.length || !isString(str)) {
    return '';
  }

  return str.replaceAll('\t', ' '.repeat(numSpaces));
};

const transformRequestToSaveToFilesystem = (item) => {
  const _item = item.draft ? item.draft : item;
  const itemToSave = {
    uid: _item.uid,
    type: _item.type,
    name: _item.name,
    seq: _item.seq,
    settings: _item.settings,
    tags: _item.tags,
    examples: _item.examples || [],
    request: {
      method: _item.request.method,
      url: _item.request.url,
      params: [],
      headers: [],
      auth: _item.request.auth,
      body: _item.request.body,
      script: _item.request.script,
      vars: _item.request.vars,
      assertions: _item.request.assertions,
      tests: _item.request.tests,
      docs: _item.request.docs
    }
  };

  if (_item.type === 'grpc-request') {
    itemToSave.request.methodType = _item.request.methodType;
    itemToSave.request.protoPath = _item.request.protoPath;
    delete itemToSave.request.params;
  }

  // Only process params for non-gRPC requests
  if (_item.type !== 'grpc-request') {
    each(_item.request.params, (param) => {
      itemToSave.request.params.push({
        uid: param.uid,
        name: param.name,
        value: param.value,
        description: param.description,
        annotations: param.annotations,
        type: param.type,
        enabled: param.enabled
      });
    });
  }

  each(_item.request.headers, (header) => {
    itemToSave.request.headers.push({
      uid: header.uid,
      name: header.name,
      value: header.value,
      description: header.description,
      annotations: header.annotations,
      enabled: header.enabled
    });
  });

  if (itemToSave.request.body.mode === 'json') {
    itemToSave.request.body = {
      ...itemToSave.request.body,
      json: replaceTabsWithSpaces(itemToSave.request.body.json)
    };
  }

  if (itemToSave.request.body.mode === 'grpc') {
    itemToSave.request.body = {
      ...itemToSave.request.body,
      grpc: itemToSave.request.body.grpc.map(({ name, content }, index) => ({
        name: name ? name : `message ${index + 1}`,
        content: replaceTabsWithSpaces(content)
      }))
    };
  }

  return itemToSave;
};

const sortCollection = (collection) => {
  const items = collection.items || [];
  let folderItems = filter(items, (item) => item.type === 'folder');
  let requestItems = filter(items, (item) => item.type !== 'folder');

  folderItems = sortByNameThenSequence(folderItems);
  requestItems = requestItems.sort((a, b) => a.seq - b.seq);

  collection.items = folderItems.concat(requestItems);

  each(folderItems, (item) => {
    sortCollection(item);
  });
};

const sortFolder = (folder = {}) => {
  const items = folder.items || [];
  let folderItems = filter(items, (item) => item.type === 'folder');
  let requestItems = filter(items, (item) => item.type !== 'folder');

  folderItems = sortByNameThenSequence(folderItems);
  requestItems = requestItems.sort((a, b) => a.seq - b.seq);

  folder.items = folderItems.concat(requestItems);

  each(folderItems, (item) => {
    sortFolder(item);
  });

  return folder;
};

const getAllRequestsInFolderRecursively = (folder = {}) => {
  let requests = [];

  if (folder.items && folder.items.length) {
    folder.items.forEach((item) => {
      // Skip transient requests
      if (item.isTransient) {
        return;
      }
      if (item.type !== 'folder') {
        requests.push(item);
      } else {
        requests = requests.concat(getAllRequestsInFolderRecursively(item));
      }
    });
  }

  return requests;
};

const getEnvVars = (environment = {}) => {
  const variables = [...(environment?.inheritedVariables || []), ...(environment?.variables || [])];
  if (!variables.length) {
    return {
      __name__: environment.name
    };
  }

  const envVars = {};
  // Apply secrets last so a secret wins over a plain variable of the same name.
  const enabledVars = variables.filter((variable) => variable.enabled);
  [...enabledVars.filter((v) => !v.secret), ...enabledVars.filter((v) => v.secret)].forEach((variable) => {
    envVars[variable.name] = resolveTypedValue(variable);
  });

  return {
    ...envVars,
    __name__: environment.name
  };
};

const getFormattedCollectionOauth2Credentials = ({ oauth2Credentials = [] }) => {
  let credentialsVariables = {};
  oauth2Credentials.forEach(({ credentialsId, credentials }) => {
    if (credentials) {
      Object.entries(credentials).forEach(([key, value]) => {
        credentialsVariables[`$oauth2.${credentialsId}.${key}`] = value;
      });
    }
  });
  return credentialsVariables;
};

/**
 * Effective tags (own + inherited) for every item in the collection, keyed by uid.
 * Resolves the whole tree in a single walk - resolving each item on its own instead would
 * re-flatten the collection once per ancestor level.
 */
const getEffectiveTagsByUid = (collection) => {
  const tagsByUid = new Map();

  const walk = (items, inheritedTags) => {
    each(items, (item) => {
      if (item.type === 'folder') {
        const folderTags = getEffectiveTags(getFolderTags(item), inheritedTags);
        tagsByUid.set(item.uid, folderTags);
        walk(item.items, folderTags);
        return;
      }
      tagsByUid.set(item.uid, getEffectiveTags(getOwnTags(item), inheritedTags));
    });
  };

  walk(collection.items, []);

  return tagsByUid;
};

const mergeAuth = (collection, request, requestTreePath) => {
  // Start with collection level auth (always consider collection auth as base)
  const collectionRoot = collection?.draft?.root || collection?.root || {};
  let collectionAuth = get(collectionRoot, 'request.auth', { mode: 'none' });
  let effectiveAuth = collectionAuth;
  let lastFolderWithAuth = null;

  // Traverse through the path to find the closest auth configuration
  for (let i of requestTreePath) {
    if (i.type === 'folder') {
      const folderRoot = i?.draft || i?.root;
      const folderAuth = get(folderRoot, 'request.auth');
      // Only consider folders that have a valid auth mode
      if (folderAuth && folderAuth.mode && folderAuth.mode !== 'inherit') {
        effectiveAuth = folderAuth;
        lastFolderWithAuth = i;
      }
    }
  }

  // If request is set to inherit, use the effective auth from collection/folders
  if (request.auth.mode === 'inherit') {
    request.auth = effectiveAuth;

    // For OAuth2, we need to handle credentials properly
    if (effectiveAuth.mode === 'oauth2') {
      if (lastFolderWithAuth) {
        // If auth is from folder, add folderUid and clear itemUid
        request.oauth2Credentials = {
          ...request.oauth2Credentials,
          folderUid: lastFolderWithAuth.uid,
          itemUid: null,
          mode: request.auth.mode
        };
      } else {
        // If auth is from collection, ensure no folderUid and no itemUid
        request.oauth2Credentials = {
          ...request.oauth2Credentials,
          folderUid: null,
          itemUid: null,
          mode: request.auth.mode
        };
      }
    }
  }
};

const resolveInheritedSettings = (settings) => {
  const resolvedSettings = {};

  // Resolve each setting individually
  Object.keys(settings).forEach((settingKey) => {
    const currentValue = settings[settingKey];

    // If setting is inherited, fallback to preferences only for timeout setting
    if (currentValue === 'inherit' || currentValue === undefined || currentValue === null) {
      if (settingKey === 'timeout') {
        resolvedSettings[settingKey] = preferencesUtil.getRequestTimeout();
      }
    } else {
      // Use the current value as-is
      resolvedSettings[settingKey] = currentValue;
    }
  });

  // Handle missing timeout setting - if timeout is not in settings, treat it as inherited
  if (!settings.hasOwnProperty('timeout')) {
    resolvedSettings.timeout = preferencesUtil.getRequestTimeout();
  }

  return resolvedSettings;
};

const sortByNameThenSequence = (items) => {
  const isSeqValid = (seq) => Number.isFinite(seq) && Number.isInteger(seq) && seq > 0;

  // Sort folders alphabetically by name
  const alphabeticallySorted = [...items].sort((a, b) => a.name && b.name && a.name.localeCompare(b.name));

  // Extract folders without 'seq'
  const withoutSeq = alphabeticallySorted.filter((f) => !isSeqValid(f['seq']));

  // Extract folders with 'seq' and sort them by 'seq'
  const withSeq = alphabeticallySorted.filter((f) => isSeqValid(f['seq'])).sort((a, b) => a.seq - b.seq);

  const sortedItems = withoutSeq;

  // Insert folders with 'seq' at their specified positions
  withSeq.forEach((item) => {
    const position = item.seq - 1;
    const existingItem = withoutSeq[position];

    // Check if there's already an item with the same sequence number
    const hasItemWithSameSeq = Array.isArray(existingItem)
      ? existingItem?.[0]?.seq === item.seq
      : existingItem?.seq === item.seq;

    if (hasItemWithSameSeq) {
      // If there's a conflict, group items with same sequence together
      const newGroup = Array.isArray(existingItem)
        ? [...existingItem, item]
        : [existingItem, item];

      withoutSeq.splice(position, 1, newGroup);
    } else {
      // Insert item at the specified position
      withoutSeq.splice(position, 0, item);
    }
  });

  // return flattened sortedItems
  return sortedItems.flat();
};

// Resolves the JS sandbox a collection's scripts run in.
// Duplicated as getJsSandboxRuntime in ipc/network/index.js; keep the two in sync.
const getJsSandboxRuntime = (collection) => {
  const securityConfig = get(collection, 'securityConfig', {});

  if (securityConfig.jsSandboxMode === 'developer') {
    return 'nodevm';
  }

  return 'quickjs';
};

module.exports = {
  getJsSandboxRuntime,
  mergeHeaders,
  getInheritedQueryParams,
  applyInheritedQueryParams,
  mergeVars,
  mergeScripts,
  mergeAuth,
  wrapAndJoinScripts,
  getTreePathFromCollectionToItem,
  getEffectiveTagsByUid,
  flattenItems,
  findItem,
  findItemInCollection,
  findItemByPathname,
  findItemInCollectionByPathname,
  findParentItemInCollection,
  findParentItemInCollectionByPathname,
  parseBruFileMeta,
  parseFileMeta,
  hydrateRequestWithUuid,
  transformRequestToSaveToFilesystem,
  sortCollection,
  sortFolder,
  getAllRequestsInFolderRecursively,
  getEnvVars,
  getFormattedCollectionOauth2Credentials,
  sortByNameThenSequence,
  resolveInheritedSettings
};
