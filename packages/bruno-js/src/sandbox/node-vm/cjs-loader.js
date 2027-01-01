const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const nodeModule = require('node:module');
const { fileURLToPath } = require('node:url');
const { AsyncLocalStorage } = require('node:async_hooks');

const { isBuiltinModule, isPathWithinAllowedRoots } = require('./utils');
const { safeGlobals } = require('./constants');
const { mixinTypedArrays } = require('../mixins/typed-arrays');

// Shared npm context (once per process) so modules aren't re-eval'd per script. #9074
const activeScriptContext = new AsyncLocalStorage();
const npmModuleEval = new AsyncLocalStorage();
const sharedNpmModuleCache = new Map();
const contextBoundModulePaths = new Set();
// path -> paths required while that module was evaluating (for context-bound eviction)
const moduleRequireGraph = new Map();
let sharedNpmSandbox = null;
let sharedNpmContext = null;

// The errors V8 reports when ES module syntax is compiled as CommonJS
const ESM_SYNTAX_ERRORS = [
  'Cannot use import statement outside a module',
  'Unexpected token \'export\'',
  'Cannot use \'import.meta\' outside a module'
];

// Scripts compiled while resolving, reused when the module is evaluated right after
const checkedScripts = new Map();

function compileNpmModule(moduleSource, filename) {
  const wrappedCode = `(function(module, exports, require, __filename, __dirname) {\n${moduleSource}\n})`;
  return new vm.Script(wrappedCode, { filename });
}

function isEsModule(filePath) {
  if (filePath.endsWith('.node') || filePath.endsWith('.json')) return false;
  try {
    checkedScripts.set(filePath, compileNpmModule(fs.readFileSync(filePath, 'utf8'), filePath));
    return false;
  } catch (error) {
    return filePath.endsWith('.mjs') || ESM_SYNTAX_ERRORS.includes(error.message);
  }
}

function resolveWithoutModuleSync(npmRequire, moduleName) {
  let resolvedUrl;
  const hooks = nodeModule.registerHooks({
    resolve(_specifier, context, nextResolve) {
      const names = [...context.conditions].filter((name) => name !== 'module-sync');
      // The first Node versions with registerHooks use a Set here
      const conditions = Array.isArray(context.conditions) ? names : new Set(names);
      resolvedUrl = nextResolve(moduleName, { ...context, conditions }).url;
      throw new Error('Only the path is needed, do not load the module');
    }
  });
  try {
    // require.resolve skips the hooks in older Node versions, and require skips them for modules
    // that are already loaded, so require a name that never is
    npmRequire('bruno-resolve-only');
  } catch {
    // Expected, see the hook above
  } finally {
    hooks.deregister();
  }
  return fileURLToPath(resolvedUrl);
}

// Node's `module-sync` condition can resolve to an ES module, but vm.Script only runs CommonJS.
// In that case, look for the package's CommonJS entry.
function resolveNpmModule(npmRequire, moduleName, localModuleCache, options) {
  const canLoad = (filePath) =>
    sharedNpmModuleCache.has(filePath) || localModuleCache?.has(filePath) || !isEsModule(filePath);

  const resolvedPath = npmRequire.resolve(moduleName, options);
  if (canLoad(resolvedPath)) return resolvedPath;

  try {
    const cjsPath = resolveWithoutModuleSync(npmRequire, moduleName);
    if (canLoad(cjsPath)) return cjsPath;
  } catch {
    // Keep the original entry, and its error, when there is no other one
  }
  return resolvedPath;
}

const BRUNO_CONTEXT_KEYS = [
  'bru',
  'req',
  'res',
  'test',
  'expect',
  'assert',
  '__brunoTestResults',
  '__bruSetScope',
  'jwt',
  'console',
  'scriptingConfig'
];

const facades = new Map();

const RUN_LOADER_STATE = Symbol('brunoRunLoaderState');

function attachRunLoaderState(scriptContext, { localModuleCache, vmContext }) {
  scriptContext[RUN_LOADER_STATE] = { localModuleCache, vmContext };
}

function getRunLoaderState(store) {
  return store?.[RUN_LOADER_STATE];
}

/**
 * Late-bound facade for a Bruno global in the shared npm context.
 * @param {string} key - The Bruno global's name
 * @param {boolean} callable - Whether the current value is a function
 */
function facadeFor(key, callable) {
  const cacheKey = `${key}:${callable ? 'fn' : 'obj'}`;
  if (facades.has(cacheKey)) {
    return facades.get(cacheKey);
  }
  const current = () => activeScriptContext.getStore()?.[key];
  const isMissing = (value) => value === undefined || value === null;
  const target = callable ? () => {} : {};

  // Cache wrappers so `bru.setVar === bru.setVar` remains true.
  const methods = new Map();
  const lateBoundMethod = (prop) => {
    if (!methods.has(prop)) {
      methods.set(prop, (...args) => {
        const value = current();
        const member = isMissing(value) ? undefined : value[prop];
        if (typeof member !== 'function') {
          throw new TypeError(`${key}.${String(prop)} is not available outside of a script execution`);
        }
        return Reflect.apply(member, value, args);
      });
    }
    return methods.get(prop);
  };
  const facade = new Proxy(target, {
    get: (_, prop) => {
      const targetDescriptor = Reflect.getOwnPropertyDescriptor(target, prop);
      if (targetDescriptor && !targetDescriptor.configurable && !targetDescriptor.writable) {
        return targetDescriptor.value;
      }
      const value = current();
      if (isMissing(value)) {
        return undefined;
      }
      const member = value[prop];
      return typeof member === 'function' ? lateBoundMethod(prop) : member;
    },
    set: (_, prop, newValue) => {
      const targetDescriptor = Reflect.getOwnPropertyDescriptor(target, prop);
      if (targetDescriptor && !targetDescriptor.configurable && !targetDescriptor.writable) {
        return Object.is(targetDescriptor.value, newValue);
      }
      const value = current();
      if (isMissing(value)) {
        return false;
      }
      value[prop] = newValue;
      return true;
    },
    has: (_, prop) => {
      const targetDescriptor = Reflect.getOwnPropertyDescriptor(target, prop);
      if (targetDescriptor && !targetDescriptor.configurable) {
        return true;
      }
      if (!Object.isExtensible(target)) {
        return false;
      }
      const value = current();
      return !isMissing(value) && prop in Object(value);
    },
    ownKeys: () => {
      // Once freeze/preventExtensions runs, only report keys on the inert target
      // or Proxy throws and the poisoned facade breaks every later script.
      if (!Object.isExtensible(target)) {
        return Reflect.ownKeys(target);
      }
      const value = current();
      const currentKeys = isMissing(value) ? [] : Reflect.ownKeys(Object(value));
      return [...new Set([...Reflect.ownKeys(target), ...currentKeys])];
    },
    getOwnPropertyDescriptor: (_, prop) => {
      const targetDescriptor = Reflect.getOwnPropertyDescriptor(target, prop);
      if (targetDescriptor && !targetDescriptor.configurable) {
        return targetDescriptor;
      }
      if (!Object.isExtensible(target)) {
        return undefined;
      }
      const value = current();
      const descriptor = isMissing(value) ? undefined : Object.getOwnPropertyDescriptor(Object(value), prop);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
    getPrototypeOf: () => {
      const value = current();
      return isMissing(value) ? null : Object.getPrototypeOf(Object(value));
    },
    apply: (_, thisArg, args) => {
      const value = current();
      if (typeof value !== 'function') {
        throw new TypeError(`${key} is not available outside of a script execution`);
      }
      return Reflect.apply(value, thisArg, args);
    }
  });
  facades.set(cacheKey, facade);
  return facade;
}

function defineDynamicGlobal(key) {
  if (Object.prototype.hasOwnProperty.call(sharedNpmSandbox, key)) {
    return;
  }
  Object.defineProperty(sharedNpmSandbox, key, {
    enumerable: true,
    configurable: true,
    get: () => {
      const evalStore = npmModuleEval.getStore();
      if (evalStore) {
        evalStore.touched.add(key);
      }
      const value = activeScriptContext.getStore()?.[key];
      if (value === undefined || value === null) {
        return undefined;
      }
      if (typeof value !== 'object' && typeof value !== 'function') {
        return value;
      }
      // Custom script globals (arrays, plain data, callbacks, require) stay raw so
      // Array.isArray / identity work. Bruno APIs need facades for late-binding.
      if (!BRUNO_CONTEXT_KEYS.includes(key)) {
        return value;
      }
      return facadeFor(key, typeof value === 'function');
    }
  });
}

function getSharedNpmContext() {
  if (!sharedNpmContext) {
    sharedNpmSandbox = Object.fromEntries(
      safeGlobals
        .filter((key) => global[key] !== undefined)
        .map((key) => [key, global[key]])
    );
    mixinTypedArrays(sharedNpmSandbox);
    sharedNpmContext = vm.createContext(sharedNpmSandbox);
    sharedNpmSandbox.global = sharedNpmSandbox;
    sharedNpmSandbox.globalThis = sharedNpmSandbox;
    BRUNO_CONTEXT_KEYS.forEach(defineDynamicGlobal);
  }
  return sharedNpmContext;
}

/**
 * Runs `fn` with `scriptContext` as the currently executing script context, so
 * npm modules called from it (or from async work it starts) resolve `bru`,
 * `req`, `res`, ... to it. Safe for interleaved executions; nested executions
 * (`bru.runRequest`) see their own context.
 * @param {Object} scriptContext - The script's vm global object
 * @param {Function} fn - The execution, typically `() => script.runInContext(...)`
 * @returns {*} Whatever `fn` returns
 */
function runWithScriptContext(scriptContext, fn) {
  getSharedNpmContext();
  for (const key of Object.keys(scriptContext)) {
    if (key !== 'global' && key !== 'globalThis') {
      defineDynamicGlobal(key);
    }
  }
  return activeScriptContext.run(scriptContext, fn);
}

/**
 * Resolve a local module path, handling files and directories
 * Follows Node.js resolution algorithm:
 * 1. Exact path (with extension)
 * 2. Path + .js extension
 * 3. Directory with package.json (main field)
 * 4. Directory with index.js
 * @param {string} fromDir - Directory to resolve from
 * @param {string} moduleName - Module name/path
 * @returns {string} Resolved absolute path
 */
function resolveLocalModulePath(fromDir, moduleName) {
  const basePath = path.resolve(fromDir, moduleName);

  // 1. If has extension, use as-is
  if (path.extname(moduleName)) {
    return path.normalize(basePath);
  }

  // 2. Try with .js extension
  const withJs = basePath + '.js';
  if (fs.existsSync(withJs)) {
    return path.normalize(withJs);
  }

  // 3. Check if it's a directory
  if (fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()) {
    // 3a. Check for package.json with main field
    const pkgPath = path.join(basePath, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.main) {
          const mainPath = path.resolve(basePath, pkg.main);
          if (fs.existsSync(mainPath)) {
            return path.normalize(mainPath);
          }
        }
      } catch {
        // Ignore JSON parse errors, fall through to index.js
      }
    }

    // 3b. Check for index.js
    const indexPath = path.join(basePath, 'index.js');
    if (fs.existsSync(indexPath)) {
      return path.normalize(indexPath);
    }
  }

  // 4. Fall back to original path (will likely fail with file not found)
  return path.normalize(basePath);
}

/**
 * Creates a custom require function with enhanced security and local module support
 * @param {Object} options - Configuration options
 * @param {string} options.collectionPath - Path to the collection directory
 * @param {Object} options.isolatedContext - The VM isolated context created with vm.createContext()
 * @param {string} options.currentModuleDir - Current module directory for resolving relative paths
 * @param {Map} options.localModuleCache - Cache for loaded modules
 * @param {string[]} options.additionalContextRootsAbsolute - Allowed roots for local file imports
 * @returns {Function} Custom require function
 */
function createCustomRequire({
  collectionPath,
  isolatedContext,
  currentModuleDir = collectionPath,
  localModuleCache = new Map(),
  additionalContextRootsAbsolute = [],
  cacheModules = false
}) {
  return (moduleName) => {
    const normalizedModuleName = moduleName.replace(/\\/g, '/');

    // 1. Handle local modules (./path, ../path)
    if (normalizedModuleName.startsWith('./') || normalizedModuleName.startsWith('../')) {
      return loadLocalModule({
        moduleName: normalizedModuleName,
        collectionPath,
        isolatedContext,
        localModuleCache,
        currentModuleDir,
        additionalContextRootsAbsolute,
        cacheModules
      });
    }

    // 2. Handle absolute paths - route through local module security checks
    // This prevents bypassing additionalContextRoots by using absolute paths
    if (path.isAbsolute(normalizedModuleName)) {
      return loadLocalModule({
        moduleName: normalizedModuleName,
        collectionPath,
        isolatedContext,
        localModuleCache,
        currentModuleDir,
        additionalContextRootsAbsolute,
        cacheModules
      });
    }

    // 3. Handle Node.js builtin modules
    // Note: Builtins are loaded via native require, bypassing VM isolation.
    // This is intentional - [`developer` mode] node-vm isolation need not be strict for builtins.
    if (isBuiltinModule(moduleName)) {
      return require(moduleName);
    }

    // 4. Handle npm modules - load INTO vm context
    return loadNpmModule({
      moduleName,
      collectionPath,
      currentModuleDir,
      isolatedContext,
      localModuleCache,
      cacheModules
    });
  };
}

/**
 * Loads a local module from the filesystem with security checks and caching
 * @param {Object} options - Configuration options
 * @returns {*} The exported content of the loaded module
 * @throws {Error} When module is outside collection path or cannot be loaded
 */
function loadLocalModule({
  moduleName,
  collectionPath,
  isolatedContext,
  localModuleCache,
  currentModuleDir,
  additionalContextRootsAbsolute = [],
  cacheModules = false
}) {
  // Validate the raw module name doesn't try to escape allowed roots
  const preliminaryPath = path.resolve(currentModuleDir, moduleName);
  if (!isPathWithinAllowedRoots(path.normalize(preliminaryPath), additionalContextRootsAbsolute)) {
    const allowedRootsDisplay = additionalContextRootsAbsolute.map((root) => `  - ${root}`).join('\n');
    throw new Error(
      `Access to files outside of the allowed context roots is not allowed: ${moduleName}\n\n`
      + `Allowed context roots:\n${allowedRootsDisplay}`
    );
  }

  // Resolve the module path, handling files and directories
  const normalizedFilePath = resolveLocalModulePath(currentModuleDir, moduleName);

  // Final security check after resolution
  if (!isPathWithinAllowedRoots(normalizedFilePath, additionalContextRootsAbsolute)) {
    const allowedRootsDisplay = additionalContextRootsAbsolute.map((root) => `  - ${root}`).join('\n');
    throw new Error(
      `Access to files outside of the allowed context roots is not allowed: ${moduleName}\n\n`
      + `Allowed context roots:\n${allowedRootsDisplay}`
    );
  }

  // Check cache - we cache moduleObj, return its exports
  if (localModuleCache.has(normalizedFilePath)) {
    return localModuleCache.get(normalizedFilePath).exports;
  }

  if (!fs.existsSync(normalizedFilePath)) {
    throw new Error(`Cannot find module ${moduleName}`);
  }

  const moduleCode = fs.readFileSync(normalizedFilePath, 'utf8');
  const moduleObj = { exports: {} };
  const moduleDir = path.dirname(normalizedFilePath);

  // Pre-populate cache with moduleObj BEFORE execution to handle circular dependencies
  // This allows re-entrant requires to get partial exports (Node.js behavior)
  // We cache moduleObj (not moduleObj.exports) so that module.exports reassignment works
  localModuleCache.set(normalizedFilePath, moduleObj);

  // Create require function for nested imports
  const moduleRequire = createCustomRequire({
    collectionPath,
    isolatedContext,
    currentModuleDir: moduleDir,
    localModuleCache,
    additionalContextRootsAbsolute,
    cacheModules
  });

  try {
    // Wrap module code in a function that receives CJS parameters
    const wrappedCode = `(function(module, exports, require, __filename, __dirname) {\n${moduleCode}\n})`;
    const compiledScript = new vm.Script(wrappedCode, { filename: normalizedFilePath });
    const moduleFunction = compiledScript.runInContext(isolatedContext);
    moduleFunction(moduleObj, moduleObj.exports, moduleRequire, normalizedFilePath, moduleDir);
    return moduleObj.exports;
  } catch (error) {
    // Remove failed module from cache to allow retry
    localModuleCache.delete(normalizedFilePath);
    throw new Error(`Error loading local module ${moduleName}: ${error.message}`);
  }
}

function recordRequireEdge(resolvedPath) {
  const parent = npmModuleEval.getStore();
  if (!parent?.resolvedPath) {
    return;
  }
  if (!moduleRequireGraph.has(parent.resolvedPath)) {
    moduleRequireGraph.set(parent.resolvedPath, new Set());
  }
  moduleRequireGraph.get(parent.resolvedPath).add(resolvedPath);
}

function evictContextBoundGraph(rootPath, rootModuleObj, localModuleCache) {
  const stack = [rootPath];
  const visited = new Set();
  while (stack.length) {
    const modulePath = stack.pop();
    if (visited.has(modulePath)) {
      continue;
    }
    visited.add(modulePath);
    contextBoundModulePaths.add(modulePath);
    const moduleObj = modulePath === rootPath ? rootModuleObj : sharedNpmModuleCache.get(modulePath);
    sharedNpmModuleCache.delete(modulePath);
    if (moduleObj) {
      localModuleCache.set(modulePath, moduleObj);
    }
    for (const dep of moduleRequireGraph.get(modulePath) || []) {
      stack.push(dep);
    }
  }
}

/**
 * Executes a module in the VM context with caching and special file handling
 * @param {Object} options - Configuration options
 * @returns {*} The exported content of the loaded module
 * @throws {Error} When module cannot be loaded
 */
function executeModuleInVmContext({
  resolvedPath,
  moduleName,
  collectionPath,
  isolatedContext,
  localModuleCache,
  cacheModules = false
}) {
  if (cacheModules) {
    recordRequireEdge(resolvedPath);
  }

  if (!cacheModules) {
    if (localModuleCache.has(resolvedPath)) {
      return localModuleCache.get(resolvedPath).exports;
    }
    return evaluateNpmModule({
      resolvedPath,
      moduleName,
      collectionPath,
      isolatedContext,
      localModuleCache,
      useSharedContext: false,
      cacheModules: false
    });
  }

  const isContextBound = contextBoundModulePaths.has(resolvedPath);

  if (isContextBound) {
    if (localModuleCache?.has(resolvedPath)) {
      return localModuleCache.get(resolvedPath).exports;
    }
    return evaluateNpmModule({
      resolvedPath,
      moduleName,
      collectionPath,
      isolatedContext,
      localModuleCache,
      useSharedContext: false,
      cacheModules: true
    });
  }

  if (sharedNpmModuleCache.has(resolvedPath)) {
    return sharedNpmModuleCache.get(resolvedPath).exports;
  }

  return evaluateNpmModule({
    resolvedPath,
    moduleName,
    collectionPath,
    isolatedContext,
    localModuleCache,
    useSharedContext: true,
    cacheModules: true
  });
}

function evaluateNpmModule({
  resolvedPath,
  moduleName,
  collectionPath,
  isolatedContext,
  localModuleCache,
  useSharedContext,
  cacheModules = false
}) {
  // Native modules (.node files) - fall back to host require
  // Note: This bypasses VM isolation for native addons.
  // This is intentional - [`developer` mode] node-vm isolation need not be strict for native modules.
  if (resolvedPath.endsWith('.node')) {
    const result = require(resolvedPath);
    const moduleObj = { exports: result };
    if (useSharedContext) {
      sharedNpmModuleCache.set(resolvedPath, moduleObj);
    } else {
      localModuleCache.set(resolvedPath, moduleObj);
    }
    return result;
  }

  // JSON files - parse directly
  if (resolvedPath.endsWith('.json')) {
    const jsonContent = fs.readFileSync(resolvedPath, 'utf8');
    const result = JSON.parse(jsonContent);
    const moduleObj = { exports: result };
    if (useSharedContext) {
      sharedNpmModuleCache.set(resolvedPath, moduleObj);
    } else {
      localModuleCache.set(resolvedPath, moduleObj);
    }
    return result;
  }

  const checkedScript = checkedScripts.get(resolvedPath);
  checkedScripts.delete(resolvedPath);
  const moduleSource = checkedScript ? null : fs.readFileSync(resolvedPath, 'utf8');
  const moduleDir = path.dirname(resolvedPath);
  const moduleObj = { exports: {} };
  const moduleCache = useSharedContext ? sharedNpmModuleCache : localModuleCache;

  moduleCache.set(resolvedPath, moduleObj);

  const moduleRequire = createNpmModuleRequire({
    collectionPath,
    currentModuleDir: moduleDir,
    isolatedContext,
    localModuleCache,
    cacheModules
  });

  const vmContext = useSharedContext ? getSharedNpmContext() : isolatedContext;
  const evalStore = { resolvedPath, touched: new Set() };

  try {
    const compiledScript = checkedScript ?? compileNpmModule(moduleSource, resolvedPath);
    const moduleFunction = compiledScript.runInContext(vmContext);
    const runModule = () => {
      moduleFunction(moduleObj, moduleObj.exports, moduleRequire, resolvedPath, moduleDir);
    };
    if (cacheModules && useSharedContext) {
      npmModuleEval.run(evalStore, runModule);
      if (evalStore.touched.size > 0) {
        evictContextBoundGraph(resolvedPath, moduleObj, localModuleCache);
      }
    } else {
      runModule();
    }
  } catch (error) {
    moduleCache.delete(resolvedPath);
    const stack = error.stack || '';
    throw new Error(`Error loading module ${moduleName}: ${error.message}\nStack: ${stack}`);
  }

  return moduleObj.exports;
}

/**
 * Loads an npm module into the vm context.
 *
 * Resolution order matches standard Node.js walk-up:
 *   1. currentModuleDir/node_modules → walk up parent dirs
 *   2. collectionPath/node_modules
 *   3. Bruno's bundled node_modules (final fallback for chai/ajv/axios/etc.)
 *
 * @param {Object} options - Configuration options
 * @returns {*} The exported content of the loaded module
 * @throws {Error} When module cannot be resolved or loaded
 */
function loadNpmModule({
  moduleName,
  collectionPath,
  currentModuleDir,
  isolatedContext,
  localModuleCache,
  cacheModules = false
}) {
  let resolvedPath;

  if (currentModuleDir) {
    try {
      const callerRequire = nodeModule.createRequire(path.join(currentModuleDir, 'package.json'));
      resolvedPath = resolveNpmModule(callerRequire, moduleName, localModuleCache);
    } catch {
      // Not found via walk-up, continue to fallbacks
    }
  }

  if (!resolvedPath && collectionPath) {
    try {
      const collectionRequire = nodeModule.createRequire(path.join(collectionPath, 'package.json'));
      resolvedPath = resolveNpmModule(collectionRequire, moduleName, localModuleCache);
    } catch {
      // Module not found in collection, continue to fallback
    }
  }

  // Fall back to Bruno's bundled node_modules
  if (!resolvedPath) {
    try {
      resolvedPath = resolveNpmModule(require, moduleName, localModuleCache, { paths: module.paths });
    } catch (mainError) {
      throw new Error(
        `Could not resolve module "${moduleName}": ${mainError.message}\n\n`
        + `Install it with: npm install ${moduleName}`
      );
    }
  }

  return executeModuleInVmContext({
    resolvedPath,
    moduleName,
    collectionPath,
    isolatedContext,
    localModuleCache,
    cacheModules
  });
}

/**
 * Creates the require function handed to a loaded npm module. Resolution is
 * plain Node.js walk-up from the module's own directory — internal relative
 * requires, sibling packages, and npm-linked / file: dependencies all resolve
 * the way native `require` would from that location.
 *
 * @param {Object} options - Configuration options
 * @returns {Function} Custom require function for npm module dependencies
 */
function markParentContextBoundIfNeeded(resolvedPath) {
  const evalStore = npmModuleEval.getStore();
  if (evalStore && contextBoundModulePaths.has(resolvedPath)) {
    evalStore.touched.add('*');
  }
}

function createNpmModuleRequire({
  collectionPath,
  currentModuleDir,
  isolatedContext,
  localModuleCache,
  cacheModules = false
}) {
  const moduleRequire = nodeModule.createRequire(path.join(currentModuleDir, 'index.js'));

  return (moduleName) => {
    // Shared parents keep this require for the process lifetime; always prefer the
    // active script run's cache/context so lazy context-bound leaves re-eval.
    const store = cacheModules ? activeScriptContext.getStore() : null;
    const runState = getRunLoaderState(store);
    const runLocalCache = runState?.localModuleCache ?? localModuleCache;
    const runContext = runState?.vmContext ?? isolatedContext;

    // Handle relative imports within npm module
    if (moduleName.startsWith('./') || moduleName.startsWith('../')) {
      const resolvedPath = moduleRequire.resolve(moduleName);
      const exports = executeModuleInVmContext({
        resolvedPath,
        moduleName,
        collectionPath,
        isolatedContext: runContext,
        localModuleCache: runLocalCache,
        cacheModules
      });
      markParentContextBoundIfNeeded(resolvedPath);
      return exports;
    }

    // Handle builtins
    // Note: Builtins are loaded via native require, bypassing VM isolation.
    // This is intentional - [`developer` mode] node-vm isolation need not be strict for builtins.
    if (isBuiltinModule(moduleName)) {
      return require(moduleName);
    }

    // Handle npm dependencies - resolve from current module's directory
    const resolvedPath = resolveNpmModule(moduleRequire, moduleName, runLocalCache);
    const exports = executeModuleInVmContext({
      resolvedPath,
      moduleName,
      collectionPath,
      isolatedContext: runContext,
      localModuleCache: runLocalCache,
      cacheModules
    });
    markParentContextBoundIfNeeded(resolvedPath);
    return exports;
  };
}

module.exports = {
  createCustomRequire,
  runWithScriptContext,
  getSharedNpmContext,
  attachRunLoaderState,
  __resetNpmModuleStateForTests: () => {
    sharedNpmModuleCache.clear();
    contextBoundModulePaths.clear();
    moduleRequireGraph.clear();
    facades.clear();
    sharedNpmSandbox = null;
    sharedNpmContext = null;
  }
};
