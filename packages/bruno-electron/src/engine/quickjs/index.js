// Copied from packages/bruno-js/src/sandbox/quickjs/index.js (commit 4951ddb88) so load-test workers can
// run Safe Mode scripts with only the libraries each script uses. Differences: requires point at
// bruno-js; executeQuickJsVmAsync loads per-library bundles (see libraries.js) instead of the whole
// bundle, and uses test-shim.js. engine/copied-from.spec.js fails when the original changes.
const path = require('node:path');
const BRUNO_JS_SANDBOX = path.join(path.dirname(require.resolve('@usebruno/js')), 'sandbox');
const fromBrunoJs = (relative) => require(path.join(BRUNO_JS_SANDBOX, relative));
const { ALL: ALL_LIBRARIES, librariesFor, libraryCode, usesTestHelper } = require('./libraries');
const addBruShimToContext = fromBrunoJs('quickjs/shims/bru');
const addBrunoRequestShimToContext = fromBrunoJs('quickjs/shims/bruno-request');
const addConsoleShimToContext = fromBrunoJs('quickjs/shims/console');
const addBrunoResponseShimToContext = fromBrunoJs('quickjs/shims/bruno-response');
const addBrunoGrpcShimToContext = fromBrunoJs('quickjs/shims/bruno-grpc');
const addTestShimToContext = require('./test-shim');
const addLibraryShimsToContext = fromBrunoJs('quickjs/shims/lib');
const { addRequireShimToContext } = fromBrunoJs('quickjs/shims/require');
const { newQuickJSWASMModuleFromVariant, newVariant, RELEASE_SYNC } = require('quickjs-emscripten');

// The engine prints its dispose-abort assertion to stderr on its own. Swallow
// that line on the CLI, where stderr is the user's screen and a handled trap
// would read as a crash; keep it in the app, whose console is not user facing.
const isElectronHost = Boolean(process.versions.electron);
const isContainedAbortLine = (line) =>
  String(line).includes('list_empty(&rt->gc_obj_list)') && String(line).includes('JS_FreeRuntime');
const quietEngineVariant = newVariant(RELEASE_SYNC, {
  emscriptenModule: {
    printErr: (line) => {
      if (isElectronHost || !isContainedAbortLine(line)) {
        console.error(line);
      }
    }
  }
});

// execute `npm run sandbox:bundle-libraries` if the below file doesn't exist
const addPathShimToContext = fromBrunoJs('quickjs/shims/lib/path');
const { marshallToVm, createManagedQuickJsContext } = fromBrunoJs('quickjs/utils');
const addCryptoUtilsShimToContext = fromBrunoJs('quickjs/shims/lib/crypto-utils');
const { wrapScriptInClosure: wrapScriptInClosureOriginal, SANDBOX } = require(path.join(BRUNO_JS_SANDBOX, '../utils/sandbox'));

// Load-test difference: drop the wrapper's leading `await bru.sleep(0)`, which makes every
// script wait a full event-loop turn before it starts. Same number of lines, so error line
// numbers still map to the .bru file.
const wrapScriptInClosure = (script, sandbox) => wrapScriptInClosureOriginal(script, sandbox).replace('await bru.sleep(0);', ';');

let QuickJSModule;
let quickJSModulePromise;
let quickJSModuleLoading = false;
let quickJSModuleRecycleCount = 0;

// Memoized WASM module for sync + async. reload swaps with no gap; failed
// reload restores the old memo, failed initial load clears it.
const loader = ({ reload = false } = {}) => {
  if (!quickJSModulePromise || (reload && !quickJSModuleLoading)) {
    const previousPromise = quickJSModulePromise;
    quickJSModuleLoading = true;
    quickJSModulePromise = newQuickJSWASMModuleFromVariant(quietEngineVariant)
      .then((mod) => {
        QuickJSModule = mod;
        return mod;
      })
      .catch((loadError) => {
        console.error(reload ? 'QuickJS module reload failed' : 'QuickJS module load failed', loadError);
        quickJSModulePromise = reload ? previousPromise : null;
        if (quickJSModulePromise) {
          return quickJSModulePromise;
        }
        throw loadError;
      })
      .finally(() => {
        quickJSModuleLoading = false;
      });
  }
  return quickJSModulePromise;
};
loader().catch(() => {});

// On dispose WASM trap, recycle the module (old one keeps serving until ready).
const recycleQuickJSModuleOnAbort = (teardownError, ownerModule) => {
  if (!(teardownError instanceof WebAssembly.RuntimeError)) {
    return false;
  }
  // Skip if this module was already replaced.
  if (!ownerModule || ownerModule === QuickJSModule) {
    quickJSModuleRecycleCount += 1;
    console.warn(
      quickJSModuleRecycleCount === 1
        ? 'QuickJS engine crashed during cleanup and was replaced; the run was not affected'
        : `QuickJS engine replaced again (${quickJSModuleRecycleCount} this session)`
    );
    loader({ reload: true }).catch(() => {});
  }
  return true;
};

const toNumber = (value) => {
  const num = Number(value);
  return Number.isInteger(num) ? parseInt(value, 10) : parseFloat(value);
};

const removeQuotes = (str) => {
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith('\'') && str.endsWith('\''))) {
    return str.slice(1, -1);
  }
  return str;
};

const executeQuickJsVm = ({ script: externalScript, context: externalContext, scriptType = 'template-literal' }) => {
  if (!externalScript?.length || typeof externalScript !== 'string') {
    return externalScript;
  }
  externalScript = externalScript?.trim();

  if (scriptType === 'template-literal') {
    if (!isNaN(Number(externalScript))) {
      const number = Number(externalScript);

      // Check if the number is too high. Too high number might get altered, see #1000
      if (number > Number.MAX_SAFE_INTEGER) {
        return externalScript;
      }

      return toNumber(externalScript);
    }

    if (externalScript === 'true') return true;
    if (externalScript === 'false') return false;
    if (externalScript === 'null') return null;
    if (externalScript === 'undefined') return undefined;

    externalScript = removeQuotes(externalScript);
  }
  let managedQuickJsContext;
  const quickJsModule = QuickJSModule;
  try {
    managedQuickJsContext = createManagedQuickJsContext(quickJsModule);
    const vm = managedQuickJsContext.vm;
    const { bru, req, res, ...variables } = externalContext;

    bru && addBruShimToContext(vm, bru);
    req && addBrunoRequestShimToContext(vm, req);
    res && addBrunoResponseShimToContext(vm, res);

    Object.entries(variables)?.forEach(([key, value]) => {
      vm.setProp(vm.global, key, marshallToVm(value, vm));
    });

    const templateLiteralText = `\`${externalScript}\``;
    const jsExpressionText = `${externalScript}`;

    let scriptText = scriptType === 'template-literal' ? templateLiteralText : jsExpressionText;

    const result = vm.evalCodeRetained(scriptText);
    if (result.error) {
      let e = vm.dump(result.error);
      result.error.dispose();
      return e;
    } else {
      let v = vm.dump(result.value);
      result.value.dispose();
      return v;
    }
  } catch (error) {
    console.error('Error executing the script!', error);
  } finally {
    try {
      managedQuickJsContext?.dispose();
    } catch (teardownError) {
      if (!recycleQuickJSModuleOnAbort(teardownError, quickJsModule)) {
        console.error('Error disposing QuickJS context', teardownError);
      }
    }
  }
};

// ---- Shared sandboxes (opt-in, load tests only) --------------------------------------
// Postman-style: a sandbox is built once with every library and reused for later scripts.
// Each worker keeps one warm sandbox per script running at that moment (a script that awaits
// keeps its own), so one script never sees another's bru/req/res mid-run. Globals, built-ins
// and library objects are NOT reset between scripts: that is what makes it fast, and what can
// leak between users. A sandbox is rebuilt after SHARED_RECYCLE_RUNS scripts or any error.
let sandboxStrategy = 'lazy';
const setSandboxStrategy = (value) => {
  sandboxStrategy = value === 'shared' ? 'shared' : 'lazy';
};
const SHARED_RECYCLE_RUNS = 500;
// Warm sandboxes per worker. When all are busy (their scripts are mid-await), a script
// waits briefly for one to free up; after SHARED_WAIT_MS it runs in a fresh, isolated
// sandbox instead, so a script that waits on another (bru.runRequest) can never deadlock.
const SHARED_MAX_SANDBOXES = 8;
const SHARED_WAIT_MS = 25;
const idleSharedSandboxes = [];
const sandboxWaiters = [];
let liveSharedSandboxes = 0;

const releaseSharedSandbox = (sandbox) => {
  const waiter = sandboxWaiters.shift();
  if (waiter) waiter(sandbox);
  else idleSharedSandboxes.push(sandbox);
};

const waitForSharedSandbox = () => new Promise((resolve) => {
  const waiter = (sandbox) => {
    clearTimeout(timer);
    resolve(sandbox);
  };
  const timer = setTimeout(() => {
    const index = sandboxWaiters.indexOf(waiter);
    if (index >= 0) sandboxWaiters.splice(index, 1);
    resolve(null);
  }, SHARED_WAIT_MS);
  sandboxWaiters.push(waiter);
});

const createSharedSandbox = async (quickJsModule) => {
  const managed = createManagedQuickJsContext(quickJsModule);
  const vm = managed.vm;
  await addCryptoUtilsShimToContext(vm);
  vm.evalCode('globalThis.requireObject = globalThis.requireObject || {};');
  ALL_LIBRARIES.forEach((name) => vm.evalCode(`(function(){ ${libraryCode(name)} })()`));
  addPathShimToContext(vm);
  await addLibraryShimsToContext(vm);
  liveSharedSandboxes += 1;
  return { managed, quickJsModule, runs: 0 };
};

const disposeSharedSandbox = (sandbox) => {
  liveSharedSandboxes -= 1;
  try {
    sandbox.managed.dispose();
  } catch (teardownError) {
    if (!recycleQuickJSModuleOnAbort(teardownError, sandbox.quickJsModule)) {
      console.error('Error disposing QuickJS context', teardownError);
    }
  }
};

const executeInSharedSandbox = async ({ script: externalScript, context: externalContext, collectionPath, scriptPath }) => {
  const quickJsModule = await loader();
  let sandbox = idleSharedSandboxes.pop();
  while (sandbox && sandbox.quickJsModule !== quickJsModule) {
    disposeSharedSandbox(sandbox);
    sandbox = idleSharedSandboxes.pop();
  }
  if (!sandbox) {
    if (liveSharedSandboxes >= SHARED_MAX_SANDBOXES) {
      sandbox = await waitForSharedSandbox();
      if (!sandbox) return null;
    } else {
      sandbox = await createSharedSandbox(quickJsModule);
    }
  }
  if (sandbox.quickJsModule !== quickJsModule) {
    disposeSharedSandbox(sandbox);
    return null;
  }
  const vm = sandbox.managed.vm;

  let scriptError;
  try {
    const { bru, req, res, test, __brunoTestResults, console: consoleFn } = externalContext;
    // Only the run's own objects are rebound; everything else stays from earlier scripts.
    consoleFn && addConsoleShimToContext(vm, consoleFn);
    bru && addBruShimToContext(vm, bru);
    bru?.grpc && addBrunoGrpcShimToContext(vm, bru.grpc);
    req && addBrunoRequestShimToContext(vm, req);
    res && addBrunoResponseShimToContext(vm, res);
    addRequireShimToContext(vm, collectionPath);
    test && __brunoTestResults && usesTestHelper(externalScript) && addTestShimToContext(vm, __brunoTestResults);

    const result = vm.evalCodeRetained(wrapScriptInClosure(externalScript, SANDBOX.QUICKJS), scriptPath);
    const promiseHandle = vm.unwrapResult(result);
    // Most scripts never wait on the host: run their jobs now and finish without giving up
    // the thread, so the sandbox is free again at once. Scripts that do wait (sendRequest,
    // runRequest, timers) take the normal async path.
    const jobs = vm.runtime.executePendingJobs();
    if (jobs?.error) jobs.error.dispose();
    const state = vm.getPromiseState(promiseHandle);
    if (state.type === 'fulfilled') {
      if (!state.notAPromise) state.value.dispose();
      promiseHandle.dispose();
    } else if (state.type === 'rejected') {
      promiseHandle.dispose();
      vm.unwrapResult({ error: state.error });
    } else {
      const settled = vm.resolvePromise(promiseHandle);
      const handlerJobs = vm.runtime.executePendingJobs();
      if (handlerJobs?.error) handlerJobs.error.dispose();
      const resolvedResult = await settled;
      promiseHandle.dispose();
      vm.unwrapResult(resolvedResult).dispose();
    }
  } catch (error) {
    error.__isQuickJS = true;
    scriptError = error;
  }

  await sandbox.managed.waitForPendingDeferreds();
  sandbox.runs += 1;
  // A script's own error leaves the sandbox usable; an engine failure does not.
  const engineFailure = scriptError && (scriptError instanceof WebAssembly.RuntimeError || /QuickJS/.test(scriptError.name || ''));
  if (engineFailure || sandbox.runs >= SHARED_RECYCLE_RUNS) {
    disposeSharedSandbox(sandbox);
  } else {
    releaseSharedSandbox(sandbox);
  }
  if (scriptError) throw scriptError;
  return undefined;
};

const executeQuickJsVmAsync = async ({ script: externalScript, context: externalContext, collectionPath, scriptPath }) => {
  if (!externalScript?.length || typeof externalScript !== 'string') {
    return externalScript;
  }
  externalScript = externalScript?.trim();
  if (sandboxStrategy === 'shared') {
    const shared = await executeInSharedSandbox({ script: externalScript, context: externalContext, collectionPath, scriptPath });
    if (shared !== null) return shared;
  }

  let managedQuickJsContext;
  let scriptError;
  let quickJsModule;
  try {
    quickJsModule = await loader();
    managedQuickJsContext = createManagedQuickJsContext(quickJsModule);
    const vm = managedQuickJsContext.vm;

    // add crypto utilities required by the crypto-js library in bundledCode
    await addCryptoUtilsShimToContext(vm);

    // Only the libraries this script uses (the original evaluates the whole ~385 KB bundle here).
    vm.evalCode('globalThis.requireObject = globalThis.requireObject || {};');
    librariesFor(externalScript).forEach((name) => vm.evalCode(`(function(){ ${libraryCode(name)} })()`));

    const { bru, req, res, test, __brunoTestResults, console: consoleFn } = externalContext;

    consoleFn && addConsoleShimToContext(vm, consoleFn);
    bru && addBruShimToContext(vm, bru);
    bru?.grpc && addBrunoGrpcShimToContext(vm, bru.grpc);
    req && addBrunoRequestShimToContext(vm, req);
    res && addBrunoResponseShimToContext(vm, res);
    addRequireShimToContext(vm, collectionPath);
    addPathShimToContext(vm);

    await addLibraryShimsToContext(vm);

    test && __brunoTestResults && usesTestHelper(externalScript) && addTestShimToContext(vm, __brunoTestResults);

    const script = wrapScriptInClosure(externalScript, SANDBOX.QUICKJS);

    const result = vm.evalCodeRetained(script, scriptPath);
    const promiseHandle = vm.unwrapResult(result);
    // The original wrapper's `await bru.sleep(0)` also started the script's queued jobs; start them here.
    const jobs = vm.runtime.executePendingJobs();
    if (jobs?.error) jobs.error.dispose();
    const settled = vm.resolvePromise(promiseHandle);
    // resolvePromise attaches its handlers inside the VM; run them too if the script is already done.
    const handlerJobs = vm.runtime.executePendingJobs();
    if (handlerJobs?.error) handlerJobs.error.dispose();
    const resolvedResult = await settled;
    promiseHandle.dispose();
    const resolvedHandle = vm.unwrapResult(resolvedResult);
    resolvedHandle.dispose();
  } catch (error) {
    error.__isQuickJS = true;
    scriptError = error;
  }

  // The run waits for every pending deferred before returning: un-awaited
  // async work is the user's choice, and the run is not done until it is.
  // The wait is unbounded by design; cancelling the request is the way out.
  if (managedQuickJsContext) {
    // No try/catch: every awaited settle promise is pre-caught at creation
    // (trackPendingDeferreds), so this await cannot reject and skip dispose.
    await managedQuickJsContext.waitForPendingDeferreds();
    try {
      managedQuickJsContext.dispose();
    } catch (teardownError) {
      const recycled = recycleQuickJSModuleOnAbort(teardownError, quickJsModule);
      if (!scriptError && !recycled) {
        scriptError = teardownError;
      } else if (!recycled) {
        console.error('Error disposing QuickJS context', teardownError);
      }
    }
  }

  if (scriptError) {
    throw scriptError;
  }
};

module.exports = {
  executeQuickJsVm,
  executeQuickJsVmAsync,
  loader,
  setSandboxStrategy
};
