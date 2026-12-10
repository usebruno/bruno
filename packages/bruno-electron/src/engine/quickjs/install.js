/**
 * Makes this thread's bruno-js script runtimes use the lazy-loading QuickJS
 * runner (./index.js) instead of bruno-js's own. Only load-test processes call
 * this, before anything loads @usebruno/js; the app's own sends are unchanged.
 *
 * bruno-js's runtimes take `executeQuickJsVmAsync` from '../sandbox/quickjs'
 * when they load, so the copy is placed in Node's module cache under that path
 * first. Set BRUNO_LOAD_EAGER_LIBS=1 to keep the original (for comparisons).
 */
const Module = require('node:module');
const path = require('node:path');

const ORIGINAL = path.join(path.dirname(require.resolve('@usebruno/js')), 'sandbox', 'quickjs', 'index.js');

const installLazyQuickJs = () => {
  if (process.env.BRUNO_LOAD_EAGER_LIBS === '1') return false;
  if (require.cache[ORIGINAL]) return false; // already loaded: too late to swap, keep the original
  const lazy = require('./index');
  const entry = new Module(ORIGINAL, module);
  entry.filename = ORIGINAL;
  entry.loaded = true;
  entry.exports = lazy;
  require.cache[ORIGINAL] = entry;
  return true;
};

// 'shared' reuses warm sandboxes between scripts (opt-in, see index.js); anything else is lazy.
const setSandboxStrategy = (strategy) => {
  if (require.cache[ORIGINAL]?.exports?.setSandboxStrategy) require.cache[ORIGINAL].exports.setSandboxStrategy(strategy);
};

module.exports = { installLazyQuickJs, setSandboxStrategy, ORIGINAL };
