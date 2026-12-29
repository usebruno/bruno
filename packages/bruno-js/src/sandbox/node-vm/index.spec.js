const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { runScriptInNodeVm } = require('./index');
const { __resetNpmModuleStateForTests } = require('./cjs-loader');

// Windows denies symlink creation without developer mode / admin. Probe once at
// module load so the dependent tests can be marked skipped in the reporter
// instead of silently no-oping mid-test.
const symlinksSupported = (() => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-symlink-probe-'));
  const link = target + '-link';
  try {
    fs.symlinkSync(target, link, 'dir');
    fs.unlinkSync(link);
    return true;
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'ENOTSUP') return false;
    throw e;
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
})();
const itIfSymlinks = symlinksSupported ? it : it.skip;

const makePkg = (parentDir, pkgName, files) => {
  const pkgDir = path.join(parentDir, pkgName);
  fs.mkdirSync(pkgDir, { recursive: true });
  for (const [relPath, content] of Object.entries(files)) {
    const filePath = path.join(pkgDir, relPath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  return pkgDir;
};

describe('node-vm sandbox', () => {
  let testDir;
  let collectionPath;

  beforeEach(() => {
    // Create a temporary test directory
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-test-'));
    collectionPath = path.join(testDir, 'collection');
    fs.mkdirSync(collectionPath);
  });

  afterEach(() => {
    // Clean up test directory
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  describe('createCustomRequire - local modules', () => {
    it('should load local module with ./ path', async () => {
      // Create a local module
      fs.writeFileSync(
        path.join(collectionPath, 'helper.js'),
        'module.exports = { value: 42 };'
      );

      const script = `
        const helper = require('./helper');
        bru.setVar('result', helper.value);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 42);
    });

    it('should load local module with ../ path', async () => {
      // Create a subdirectory and modules
      const subDir = path.join(collectionPath, 'subdir');
      fs.mkdirSync(subDir);
      fs.writeFileSync(
        path.join(collectionPath, 'parent.js'),
        'module.exports = { name: "parent" };'
      );
      fs.writeFileSync(
        path.join(subDir, 'child.js'),
        'const parent = require("../parent"); module.exports = parent;'
      );

      const script = `
        const child = require('./subdir/child');
        bru.setVar('result', child.name);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'parent');
    });

    it('should handle backslashes on Windows', async () => {
      const subDir = path.join(collectionPath, 'utils');
      fs.mkdirSync(subDir);
      fs.writeFileSync(
        path.join(subDir, 'module.js'),
        'module.exports = { platform: "cross-platform" };'
      );

      // Simulate Windows-style path with backslashes
      const script = `
        const mod = require('.\\\\utils\\\\module');
        bru.setVar('result', mod.platform);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'cross-platform');
    });

    it('should block access outside collection path', async () => {
      const script = `
        const outside = require('../../outside');
      `;

      const context = { console: console };

      await expect(
        runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
      ).rejects.toThrow('Access to files outside of the allowed context roots is not allowed');
    });

    it('should block absolute paths outside allowed roots', async () => {
      // Try to require an absolute path outside the collection
      const script = `
        const secret = require('/etc/passwd');
      `;

      const context = { console: console };

      await expect(
        runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
      ).rejects.toThrow('Access to files outside of the allowed context roots is not allowed');
    });

    it('should allow absolute paths within allowed roots', async () => {
      // Create a module in the collection
      fs.writeFileSync(
        path.join(collectionPath, 'absolute-test.js'),
        'module.exports = { loaded: true };'
      );

      // Use absolute path to require it
      const absolutePath = path.join(collectionPath, 'absolute-test.js');
      const script = `
        const mod = require('${absolutePath.replace(/\\/g, '\\\\')}');
        bru.setVar('result', mod.loaded);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });
  });

  describe('createCustomRequire - additionalContextRoots', () => {
    it('should allow module access from additionalContextRoots', async () => {
      // Create an additional context root at same level as collection
      const additionalRoot = path.join(testDir, 'shared');
      fs.mkdirSync(additionalRoot);
      fs.writeFileSync(
        path.join(additionalRoot, 'shared.js'),
        'module.exports = { shared: true };'
      );

      // From collection, traverse up to testDir, then into shared directory
      const script = `
        const shared = require('../shared/shared');
        bru.setVar('result', shared.shared);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [additionalRoot]
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should handle relative additionalContextRoots path', async () => {
      // Create a sibling directory to collection
      const libsDir = path.join(testDir, 'libs');
      fs.mkdirSync(libsDir);
      fs.writeFileSync(
        path.join(libsDir, 'lib.js'),
        'module.exports = { fromLib: "yes" };'
      );

      const script = `
        const lib = require('../libs/lib');
        bru.setVar('result', lib.fromLib);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: ['../libs']
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'yes');
    });

    it('should handle nested additional context roots modules', async () => {
      // Create an additional context root
      const additionalRoot = path.join(testDir, 'shared');
      fs.mkdirSync(additionalRoot);
      fs.writeFileSync(
        path.join(additionalRoot, 'allowed.js'),
        'module.exports = { allowed: true };'
      );

      // Create a nested module that tries to require from additional root
      fs.writeFileSync(
        path.join(collectionPath, 'parent.js'),
        `
          const allowed = require('../shared/allowed');
          module.exports = { nestedAccess: allowed.allowed };
          `
      );

      const script = `
          const parent = require('./parent');
          bru.setVar('result', parent.nestedAccess);
        `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [additionalRoot]
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      // Nested module should successfully access the additional root
      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should not cross-resolve npm package from a sibling additionalContextRoot when required by a collection script', async () => {
      // Package lives only in additionalRoot/node_modules — the collection has
      // no dependency declared for it.
      const additionalRoot = path.join(testDir, 'shared');
      makePkg(path.join(additionalRoot, 'node_modules'), 'shared-package', {
        'index.js': 'module.exports = { fromShared: true };'
      });

      // A COLLECTION script directly requiring `shared-package` must fail:
      // native Node walk-up from the collection never reaches a sibling
      // additional root's node_modules, and cross-root discovery for bare-name
      // resolution is intentionally not implemented. The supported patterns
      // are (a) require the package from a shared script that itself lives
      // inside additionalRoot (see the next test), or (b) declare the dep in
      // the collection's own package.json.
      const script = `require('shared-package');`;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [additionalRoot]
      };

      await expect(
        runScriptInNodeVm({ script, context, collectionPath, scriptingConfig })
      ).rejects.toThrow(/Could not resolve module "shared-package"/);
    });

    it('should resolve npm module required by a shared script in additionalContextRoots', async () => {
      const additionalRoot = path.join(testDir, 'shared');
      makePkg(path.join(additionalRoot, 'node_modules'), 'shared-util', {
        'index.js': 'module.exports = { parse: function(s) { return JSON.parse(s); } };'
      });
      fs.writeFileSync(
        path.join(additionalRoot, 'parser.js'),
        'const sharedUtil = require("shared-util"); module.exports = { parse: sharedUtil.parse };'
      );

      // Collection script requires the shared local script, which internally
      // requires an npm package from the shared root's node_modules
      const script = `
        const parser = require('../shared/parser');
        const result = parser.parse('{"ok":true}');
        bru.setVar('result', result.ok);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [additionalRoot]
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should walk up from a nested shared script to find its npm dependency', async () => {
      // Structure:
      //   shared/
      //     node_modules/deep-dep/index.js   ← package hoisted at shared root
      //     deep/nested/parser.js            ← requires 'deep-dep'
      const additionalRoot = path.join(testDir, 'shared');
      const nestedDir = path.join(additionalRoot, 'deep', 'nested');
      fs.mkdirSync(nestedDir, { recursive: true });

      makePkg(path.join(additionalRoot, 'node_modules'), 'deep-dep', {
        'index.js': 'module.exports = { walkedUp: true };'
      });

      fs.writeFileSync(
        path.join(nestedDir, 'parser.js'),
        'const dep = require("deep-dep"); module.exports = { ok: dep.walkedUp };'
      );

      const script = `
        const parser = require('../shared/deep/nested/parser');
        bru.setVar('result', parser.ok);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [additionalRoot]
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    itIfSymlinks('should resolve npm modules when additionalContextRoots points at a symlink', async () => {
      // Physical location of the shared root
      const realShared = path.join(testDir, 'real-shared');
      makePkg(path.join(realShared, 'node_modules'), 'symlinked-lib', {
        'index.js': 'module.exports = { via: "symlink" };'
      });

      // Shared script inside the real location that requires the npm package.
      // Loaded through the symlink below.
      fs.writeFileSync(
        path.join(realShared, 'helper.js'),
        'const pkg = require("symlinked-lib"); module.exports = { via: pkg.via };'
      );

      // User-facing symlink that Bruno is told to treat as the shared root.
      const linkedShared = path.join(testDir, 'linked-shared');
      fs.symlinkSync(realShared, linkedShared, 'dir');

      const script = `
        const helper = require('../linked-shared/helper');
        bru.setVar('via', helper.via);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const scriptingConfig = {
        additionalContextRoots: [linkedShared]
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('via', 'symlink');
    });

    itIfSymlinks('should allow subpath imports into an npm-linked package', async () => {
      // Physical location of a multi-file package outside every declared root.
      // Subpath file utils.js — require('subpath-pkg/utils') maps to utils.js
      // (a file, not a directory-with-index.js).
      const externalPkg = makePkg(testDir, 'external-subpath-pkg', {
        'package.json': JSON.stringify({ name: 'subpath-pkg', main: 'index.js' }),
        'index.js': 'module.exports = { root: true };',
        'utils.js': 'module.exports = { greet: () => "sub-hello" };'
      });

      const nodeModulesDir = path.join(collectionPath, 'node_modules');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.symlinkSync(externalPkg, path.join(nodeModulesDir, 'subpath-pkg'), 'dir');

      const script = `
        const utils = require('subpath-pkg/utils');
        bru.setVar('result', utils.greet());
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'sub-hello');
    });

    itIfSymlinks('should allow internal relative requires inside an npm-linked package', async () => {
      // Physical location of a multi-file package outside every declared root.
      const externalPkg = makePkg(testDir, 'external-pkg', {
        'package.json': JSON.stringify({ name: 'linked-pkg', main: 'index.js' }),
        'index.js': 'const util = require("./util"); module.exports = { greet: util.greet };',
        'util.js': 'module.exports = { greet: () => "hello" };'
      });

      // npm-link style: collection has node_modules/<pkg> as a symlink to the
      // physical location that lives outside the collection.
      const nodeModulesDir = path.join(collectionPath, 'node_modules');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.symlinkSync(externalPkg, path.join(nodeModulesDir, 'linked-pkg'), 'dir');

      const script = `
        const pkg = require('linked-pkg');
        bru.setVar('result', pkg.greet());
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'hello');
    });

    it('should allow a package in collection node_modules to require a sibling package', async () => {
      // Two packages installed side-by-side in the collection's node_modules —
      // pkg-a transitively requires pkg-b.
      const nodeModulesDir = path.join(collectionPath, 'node_modules');
      makePkg(nodeModulesDir, 'pkg-a', {
        'package.json': JSON.stringify({ name: 'pkg-a', main: 'index.js' }),
        'index.js': 'const b = require("pkg-b"); module.exports = { value: b.value + 1 };'
      });
      makePkg(nodeModulesDir, 'pkg-b', {
        'package.json': JSON.stringify({ name: 'pkg-b', main: 'index.js' }),
        'index.js': 'module.exports = { value: 41 };'
      });

      const script = `
        const a = require('pkg-a');
        bru.setVar('result', a.value);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 42);
    });

    itIfSymlinks('should allow a scoped npm-linked package', async () => {
      // Physical location of a scoped multi-file package outside every declared root.
      const externalPkg = makePkg(testDir, 'external-scoped-pkg', {
        'package.json': JSON.stringify({ name: '@bruno/scoped-pkg', main: 'index.js' }),
        'index.js': 'const util = require("./util"); module.exports = { greet: util.greet };',
        'util.js': 'module.exports = { greet: () => "scoped-hello" };'
      });

      const scopeDir = path.join(collectionPath, 'node_modules', '@bruno');
      fs.mkdirSync(scopeDir, { recursive: true });
      fs.symlinkSync(externalPkg, path.join(scopeDir, 'scoped-pkg'), 'dir');

      const script = `
        const pkg = require('@bruno/scoped-pkg');
        bru.setVar('result', pkg.greet());
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'scoped-hello');
    });
  });

  describe('createCustomRequire - npm modules', () => {
    it('should load npm module', async () => {
      const script = `
        const lodash = require('lodash');
        bru.setVar('result', typeof lodash.get);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function');
    });
  });

  describe('createCustomRequire - module caching', () => {
    it('should cache loaded modules', async () => {
      // Module increments a counter each time it's executed
      // If caching works, counter should only be 1 after multiple requires
      fs.writeFileSync(
        path.join(collectionPath, 'cached.js'),
        `
        if (!global._cacheTestCount) global._cacheTestCount = 0;
        global._cacheTestCount++;
        module.exports = { id: Date.now() };
        `
      );

      const script = `
        const mod1 = require('./cached');
        const mod2 = require('./cached');
        const mod3 = require('./cached');
        bru.setVar('sameInstance', mod1 === mod2 && mod2 === mod3);
        bru.setVar('loadCount', global._cacheTestCount);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      // All requires should return the same cached instance
      expect(context.bru.setVar).toHaveBeenCalledWith('sameInstance', true);
      // Module should only be executed once
      expect(context.bru.setVar).toHaveBeenCalledWith('loadCount', 1);
    });

    it('should handle circular dependencies', async () => {
      // Create two modules that require each other
      fs.writeFileSync(
        path.join(collectionPath, 'circularA.js'),
        `
        exports.name = 'A';
        const B = require('./circularB');
        exports.fromB = B.name;
        `
      );
      fs.writeFileSync(
        path.join(collectionPath, 'circularB.js'),
        `
        exports.name = 'B';
        const A = require('./circularA');
        exports.fromA = A.name;
        `
      );

      const script = `
        const A = require('./circularA');
        // A loads first, sets exports.name='A', then requires B
        // B loads, sets exports.name='B', requires A (gets partial: {name:'A'})
        // B finishes with {name:'B', fromA:'A'}
        // A finishes with {name:'A', fromB:'B'}
        bru.setVar('result', A.name + '-' + A.fromB);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'A-B');
    });
  });

  describe('createCustomRequire - npm modules are shared across script executions', () => {
    const scriptingConfig = { cacheModules: true };

    beforeEach(() => {
      __resetNpmModuleStateForTests();
    });

    it('should evaluate an npm module once per process, not once per script context', async () => {
      const marker = `_npmEvalCount_${Date.now()}`;
      makePkg(path.join(collectionPath, 'node_modules'), 'counted-module', {
        'index.js': `
          process.${marker} = (process.${marker} || 0) + 1;
          module.exports = { token: Symbol('counted') };
        `
      });

      const script = `
        const mod = require('counted-module');
        bru.setVar('token', mod.token);
      `;
      const contextA = { bru: { setVar: jest.fn() }, console };
      const contextB = { bru: { setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(process[marker]).toBe(1);
      expect(contextA.bru.setVar.mock.calls[0][1]).toBe(contextB.bru.setVar.mock.calls[0][1]);
      delete process[marker];
    });

    it('should keep Date/Array/Object instanceof true for values from cached npm modules', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'realm-values', {
        'index.js': `
          module.exports = {
            date: () => new Date(0),
            array: () => [1],
            object: () => ({ a: 1 }),
            map: () => new Map([['k', 1]]),
            set: () => new Set([1]),
            regexp: () => /x/,
            error: () => new Error('e')
          };
        `
      });

      const script = `
        const v = require('realm-values');
        bru.setVar('checks', [
          v.date() instanceof Date,
          v.array() instanceof Array,
          v.object() instanceof Object,
          v.map() instanceof Map,
          v.set() instanceof Set,
          v.regexp() instanceof RegExp,
          v.error() instanceof Error
        ].every(Boolean));
      `;
      const context = { bru: { setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('checks', true);
    });

    it('should not let Object.freeze(bru) in one script poison later scripts', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'bru-freezer', {
        'index.js': `
          module.exports = {
            freeze: () => { Object.freeze(bru); return true; },
            read: (name) => bru.getVar(name)
          };
        `
      });

      const freezeScript = `
        bru.setVar('froze', require('bru-freezer').freeze());
      `;
      const readScript = `
        bru.setVar('seen', require('bru-freezer').read('who'));
      `;
      const contextA = { bru: { getVar: jest.fn(), setVar: jest.fn() }, console };
      const contextB = {
        bru: { getVar: jest.fn().mockReturnValue('B'), setVar: jest.fn() },
        console
      };

      await runScriptInNodeVm({ script: freezeScript, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script: readScript, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('froze', true);
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'B');
    });

    it('should let a cached npm module see the bru of the script currently running', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'bru-reader', {
        'index.js': `module.exports = { read: (name) => bru.getVar(name) };`
      });

      const script = `
        const reader = require('bru-reader');
        bru.setVar('seen', reader.read('who'));
      `;
      const contextA = { bru: { getVar: jest.fn().mockReturnValue('A'), setVar: jest.fn() }, console };
      const contextB = { bru: { getVar: jest.fn().mockReturnValue('B'), setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('seen', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'B');
      expect(contextA.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.getVar).toHaveBeenCalledTimes(1);
    });

    it('should switch req dynamically but preserve the module-load URL snapshot', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'request-url-reader', {
        'index.js': `
          const urlAtLoad = req.getUrl();
          module.exports = {
            read: () => req.getUrl(),
            readCaptured: () => urlAtLoad
          };
        `
      });

      const script = `
        const reader = require('request-url-reader');
        bru.setVar('dynamicUrl', reader.read());
        bru.setVar('capturedUrl', reader.readCaptured());
      `;
      const makeContext = (url) => ({
        bru: { setVar: jest.fn() },
        req: { getUrl: jest.fn().mockReturnValue(url) },
        console
      });
      const contextA = makeContext('https://example.com/a');
      const contextB = makeContext('https://example.com/b');

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('dynamicUrl', 'https://example.com/a');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('dynamicUrl', 'https://example.com/b');
      expect(contextA.bru.setVar).toHaveBeenCalledWith('capturedUrl', 'https://example.com/a');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('capturedUrl', 'https://example.com/b');
    });

    it.each([
      ['the first-started script finishes first', 5, 40],
      ['the first-started script finishes last', 40, 5]
    ])('should keep interleaved executions bound to their own bru when %s', async (_, delayA, delayB) => {
      makePkg(path.join(collectionPath, 'node_modules'), 'bru-reader-async', {
        'index.js': `module.exports = { read: (name) => bru.getVar(name) };`
      });

      const scriptFor = (delayMs) => `
        const reader = require('bru-reader-async');
        await new Promise((resolve) => setTimeout(resolve, ${delayMs}));
        bru.setVar('seen', reader.read('who'));
      `;
      const contextA = { bru: { getVar: jest.fn().mockReturnValue('A'), setVar: jest.fn() }, console };
      const contextB = { bru: { getVar: jest.fn().mockReturnValue('B'), setVar: jest.fn() }, console };

      await Promise.all([
        runScriptInNodeVm({ script: scriptFor(delayA), context: contextA, collectionPath, scriptingConfig }),
        runScriptInNodeVm({ script: scriptFor(delayB), context: contextB, collectionPath, scriptingConfig })
      ]);

      expect(contextA.bru.setVar).toHaveBeenCalledWith('seen', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'B');
      expect(contextA.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.getVar).toHaveBeenCalledTimes(1);
    });

    it('should let a module that captured bru at load time talk to the current script', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'bru-capturer', {
        'index.js': `
          const captured = bru;
          const { getVar } = bru;
          module.exports = {
            viaCaptured: (name) => captured.getVar(name),
            viaDestructured: (name) => getVar(name),
            hasSetVar: () => 'setVar' in captured,
            setThroughCaptured: (name, value) => { captured.setVar(name, value); },
            types: () => typeof captured + '/' + typeof console + '/' + typeof test
          };
        `
      });

      const script = `
        const capturer = require('bru-capturer');
        capturer.setThroughCaptured('seen', capturer.viaCaptured('who') + capturer.viaDestructured('who'));
        bru.setVar('hasSetVar', capturer.hasSetVar());
        bru.setVar('types', capturer.types());
      `;
      const makeContext = (who) => ({
        bru: { getVar: jest.fn().mockReturnValue(who), setVar: jest.fn() },
        test: () => {},
        console
      });
      const contextA = makeContext('A');
      const contextB = makeContext('B');

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('seen', 'AA');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'BB');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('hasSetVar', true);
      expect(contextB.bru.setVar).toHaveBeenCalledWith('types', 'object/object/function');
      expect(contextA.bru.getVar).toHaveBeenCalledTimes(2);
      expect(contextB.bru.getVar).toHaveBeenCalledTimes(2);
    });

    it('should preserve mutable singleton state across script executions', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'stateful-module', {
        'index.js': `
          let count = 0;
          module.exports = { next: () => ++count };
        `
      });

      const script = `bru.setVar('count', require('stateful-module').next());`;
      const contextA = { bru: { setVar: jest.fn() }, console };
      const contextB = { bru: { setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('count', 1);
      expect(contextB.bru.setVar).toHaveBeenCalledWith('count', 2);
    });

    it('should preserve Bruno global identity and cross-realm behavior inside npm modules', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'identity-reader', {
        'index.js': `
          module.exports = {
            sameBru: () => bru === globalThis.bru,
            readArray: (value) => Array.isArray(value)
          };
        `
      });

      const array = [];
      const context = { bru: { setVar: jest.fn() }, array, console };
      const script = `
        const reader = require('identity-reader');
        bru.setVar('sameBru', reader.sameBru());
        bru.setVar('arrayIsArray', reader.readArray(array));
      `;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig });

      expect(context.bru.setVar).toHaveBeenCalledWith('sameBru', true);
      expect(context.bru.setVar).toHaveBeenCalledWith('arrayIsArray', true);
    });

    it('should bind callbacks created by cached npm modules to their calling script', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'callback-runner', {
        'index.js': `
          module.exports = {
            runLater: (callback) => new Promise((resolve) => {
              setTimeout(() => { callback(); resolve(); }, 5);
            })
          };
        `
      });

      const scriptFor = (value) => `
        await require('callback-runner').runLater(() => bru.setVar('value', '${value}'));
      `;
      const contextA = { bru: { setVar: jest.fn() }, console };
      const contextB = { bru: { setVar: jest.fn() }, console };

      await Promise.all([
        runScriptInNodeVm({ script: scriptFor('A'), context: contextA, collectionPath, scriptingConfig }),
        runScriptInNodeVm({ script: scriptFor('B'), context: contextB, collectionPath, scriptingConfig })
      ]);

      expect(contextA.bru.setVar).toHaveBeenCalledWith('value', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('value', 'B');
    });

    it('should keep bru available when req.onFail runs after the script ends', async () => {
      let onFailHandler;
      const req = {
        onFail(callback) {
          onFailHandler = callback;
        }
      };
      const context = {
        bru: { setVar: jest.fn() },
        req,
        console
      };

      await runScriptInNodeVm({
        script: `
          req.onFail(() => {
            bru.setVar('token', 'after');
          });
        `,
        context,
        collectionPath,
        scriptingConfig
      });

      expect(typeof onFailHandler).toBe('function');
      onFailHandler(new Error('Connection failed'));
      expect(context.bru.setVar).toHaveBeenCalledWith('token', 'after');
    });

    it('should restore req.onFail after a syntax-error run so a later run uses a fresh wrapper', async () => {
      let onFailHandler;
      const req = {
        onFail(callback) {
          onFailHandler = callback;
        }
      };
      const originalOnFail = req.onFail;

      await expect(
        runScriptInNodeVm({
          script: 'this is not valid js {{{',
          context: { bru: {}, req, console },
          collectionPath,
          scriptingConfig
        })
      ).rejects.toThrow();

      expect(req.onFail).toBe(originalOnFail);

      const context = {
        bru: { setVar: jest.fn() },
        req,
        console
      };
      await runScriptInNodeVm({
        script: `
          req.onFail(() => {
            bru.setVar('token', 'after');
          });
        `,
        context,
        collectionPath,
        scriptingConfig
      });

      expect(typeof onFailHandler).toBe('function');
      onFailHandler(new Error('Connection failed'));
      expect(context.bru.setVar).toHaveBeenCalledWith('token', 'after');
    });

    it('should not expose loader internals as script globals', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console
      };

      await runScriptInNodeVm({
        script: `
          bru.setVar('vm', typeof __brunoVmContext);
          bru.setVar('cache', typeof __brunoLocalModuleCache);
        `,
        context,
        collectionPath,
        scriptingConfig
      });

      expect(context.bru.setVar).toHaveBeenCalledWith('vm', 'undefined');
      expect(context.bru.setVar).toHaveBeenCalledWith('cache', 'undefined');
    });

    it('should read a missing key as undefined and still call it once a later execution provides a function', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'helper-caller', {
        'index.js': `module.exports = { probe: () => typeof helper, run: () => helper('x') };`
      });

      const contextA = { bru: { setVar: jest.fn() }, helper: undefined, console };
      await runScriptInNodeVm({
        script: `bru.setVar('probe', require('helper-caller').probe());`,
        context: contextA, collectionPath, scriptingConfig
      });

      const helper = jest.fn().mockReturnValue('called');
      const contextB = { bru: { setVar: jest.fn() }, helper, console };
      await runScriptInNodeVm({
        script: `bru.setVar('ran', require('helper-caller').run());`,
        context: contextB, collectionPath, scriptingConfig
      });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('probe', 'undefined');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('ran', 'called');
      expect(helper).toHaveBeenCalledWith('x');
    });

    it('should preserve primitive custom globals for npm modules', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'primitive-reader', {
        'index.js': `
          module.exports = {
            read: () => [typeof scalar, scalar, typeof flag, flag].join(':')
          };
        `
      });

      const context = {
        bru: { setVar: jest.fn() },
        scalar: 'value',
        flag: false,
        console
      };

      await runScriptInNodeVm({
        script: `bru.setVar('result', require('primitive-reader').read());`,
        context,
        collectionPath,
        scriptingConfig
      });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'string:value:boolean:false');
    });

    it('should re-evaluate a parent that snapshots a context-bound dependency at load time', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'leaf-bru-snapshot', {
        'index.js': `module.exports = { who: bru.getVar('who') };`
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'parent-bru-snapshot', {
        'index.js': `
          const leaf = require('leaf-bru-snapshot');
          module.exports = { who: leaf.who };
        `
      });

      const script = `bru.setVar('seen', require('parent-bru-snapshot').who);`;
      const contextA = { bru: { getVar: jest.fn().mockReturnValue('A'), setVar: jest.fn() }, console };
      const contextB = { bru: { getVar: jest.fn().mockReturnValue('B'), setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('seen', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'B');
      expect(contextA.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextA.bru.setVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.setVar).toHaveBeenCalledTimes(1);
    });

    it('should re-evaluate a three-level parent chain that snapshots bru at the leaf', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'deep-leaf-bru', {
        'index.js': `module.exports = { who: bru.getVar('who') };`
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'deep-mid-bru', {
        'index.js': `
          const leaf = require('deep-leaf-bru');
          module.exports = { who: leaf.who };
        `
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'deep-root-bru', {
        'index.js': `
          const mid = require('deep-mid-bru');
          module.exports = { who: mid.who };
        `
      });

      const script = `bru.setVar('seen', require('deep-root-bru').who);`;
      const contextA = { bru: { getVar: jest.fn().mockReturnValue('A'), setVar: jest.fn() }, console };
      const contextB = { bru: { getVar: jest.fn().mockReturnValue('B'), setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('seen', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('seen', 'B');
      expect(contextA.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.getVar).toHaveBeenCalledTimes(1);
      expect(contextA.bru.setVar).toHaveBeenCalledTimes(1);
      expect(contextB.bru.setVar).toHaveBeenCalledTimes(1);
    });

    it('should still share an inert transitive npm module tree across scripts', async () => {
      const marker = `_inertParentEval_${Date.now()}`;
      makePkg(path.join(collectionPath, 'node_modules'), 'inert-leaf', {
        'index.js': `module.exports = { token: Symbol('inert') };`
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'inert-parent', {
        'index.js': `
          process.${marker} = (process.${marker} || 0) + 1;
          module.exports = { token: require('inert-leaf').token };
        `
      });

      const script = `bru.setVar('token', require('inert-parent').token);`;
      const contextA = { bru: { setVar: jest.fn() }, console };
      const contextB = { bru: { setVar: jest.fn() }, console };

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(process[marker]).toBe(1);
      expect(contextA.bru.setVar.mock.calls[0][1]).toBe(contextB.bru.setVar.mock.calls[0][1]);
      delete process[marker];
    });

    it('should re-evaluate a context-bound leaf required lazily from a shared parent', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'lazy-leaf-bru', {
        'index.js': `
          let calls = 0;
          calls += 1;
          const who = bru.getVar('who');
          module.exports = {
            calls: () => calls,
            who: () => who,
            liveWho: () => bru.getVar('who')
          };
        `
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'lazy-parent-inert', {
        'index.js': `
          module.exports = {
            loadLeaf: () => require('lazy-leaf-bru')
          };
        `
      });

      const script = `
        const leaf = require('lazy-parent-inert').loadLeaf();
        bru.setVar('calls', leaf.calls());
        bru.setVar('who', leaf.who());
        bru.setVar('liveWho', leaf.liveWho());
      `;
      const makeContext = (who) => ({
        bru: { getVar: jest.fn().mockReturnValue(who), setVar: jest.fn() },
        console
      });
      const contextA = makeContext('A');
      const contextB = makeContext('B');
      const contextC = makeContext('C');

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextC, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('calls', 1);
      expect(contextB.bru.setVar).toHaveBeenCalledWith('calls', 1);
      expect(contextC.bru.setVar).toHaveBeenCalledWith('calls', 1);
      expect(contextA.bru.setVar).toHaveBeenCalledWith('who', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('who', 'B');
      expect(contextC.bru.setVar).toHaveBeenCalledWith('who', 'C');
      expect(contextA.bru.setVar).toHaveBeenCalledWith('liveWho', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('liveWho', 'B');
      expect(contextC.bru.setVar).toHaveBeenCalledWith('liveWho', 'C');
    });

    it('should re-evaluate both sides of a context-bound circular npm dependency', async () => {
      makePkg(path.join(collectionPath, 'node_modules'), 'cycle-a', {
        'index.js': `
          let calls = 0;
          calls += 1;
          exports.calls = () => calls;
          exports.who = bru.getVar('who');
          const b = require('cycle-b');
          exports.fromB = () => b.aWho();
        `
      });
      makePkg(path.join(collectionPath, 'node_modules'), 'cycle-b', {
        'index.js': `
          // Inert at load except for the cycle edge — must not stay shared with
          // a stale capture of cycle-a's exports across script runs.
          const a = require('cycle-a');
          exports.aWho = () => a.who;
        `
      });

      const script = `
        const a = require('cycle-a');
        bru.setVar('calls', a.calls());
        bru.setVar('who', a.who);
        bru.setVar('fromB', a.fromB());
      `;
      const makeContext = (who) => ({
        bru: { getVar: jest.fn().mockReturnValue(who), setVar: jest.fn() },
        console
      });
      const contextA = makeContext('A');
      const contextB = makeContext('B');

      await runScriptInNodeVm({ script, context: contextA, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: contextB, collectionPath, scriptingConfig });

      expect(contextA.bru.setVar).toHaveBeenCalledWith('calls', 1);
      expect(contextB.bru.setVar).toHaveBeenCalledWith('calls', 1);
      expect(contextA.bru.setVar).toHaveBeenCalledWith('who', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('who', 'B');
      expect(contextA.bru.setVar).toHaveBeenCalledWith('fromB', 'A');
      expect(contextB.bru.setVar).toHaveBeenCalledWith('fromB', 'B');
    });

    it('should keep collection-local modules per script context', async () => {
      const marker = `_localEvalCount_${Date.now()}`;
      fs.writeFileSync(
        path.join(collectionPath, 'local-counted.js'),
        `process.${marker} = (process.${marker} || 0) + 1; module.exports = {};`
      );
      const script = `require('./local-counted');`;

      await runScriptInNodeVm({ script, context: { bru: {}, console }, collectionPath, scriptingConfig });
      await runScriptInNodeVm({ script, context: { bru: {}, console }, collectionPath, scriptingConfig });

      expect(process[marker]).toBe(2);
      delete process[marker];
    });
  });

  describe('createCustomRequire - Node.js builtin modules', () => {
    it('should load builtin modules (crypto)', async () => {
      const script = `
        const crypto = require('crypto');
        bru.setVar('result', typeof crypto.createHash);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function');
    });

    it('should support node: prefix syntax', async () => {
      const script = `
        const path = require('node:path');
        bru.setVar('result', typeof path.join);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function');
    });

    it('should allow all builtin modules including fs', async () => {
      const script = `
        const fs = require('fs');
        bru.setVar('result', typeof fs.readFileSync);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function');
    });

    it('should load multiple builtins', async () => {
      const script = `
        const url = require('url');
        const util = require('util');
        const buffer = require('buffer');
        const fs = require('fs');
        bru.setVar('result', typeof url.parse + '-' + typeof util.format + '-' + typeof buffer.Buffer + '-' + typeof fs.readFileSync);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function-function-function-function');
    });
  });

  describe('createCustomRequire - npm modules in vm context', () => {
    it('should load npm modules from collection into vm context', async () => {
      // Create a mock npm module in collection's node_modules
      const nodeModulesDir = path.join(collectionPath, 'node_modules', 'test-module');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(nodeModulesDir, 'index.js'),
        'module.exports = { name: "test-module", value: 123 };'
      );

      const script = `
        const testMod = require('test-module');
        bru.setVar('result', testMod.name + '-' + testMod.value);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'test-module-123');
    });

    it('should handle npm module with dependencies', async () => {
      // Create a mock npm module with internal dependencies
      const nodeModulesDir = path.join(collectionPath, 'node_modules', 'parent-module');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(nodeModulesDir, 'helper.js'),
        'module.exports = { helper: true };'
      );
      fs.writeFileSync(
        path.join(nodeModulesDir, 'index.js'),
        'const helper = require("./helper"); module.exports = { hasHelper: helper.helper };'
      );

      const script = `
        const parentMod = require('parent-module');
        bru.setVar('result', parentMod.hasHelper);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should provide bru object to npm modules', async () => {
      const nodeModulesDir = path.join(collectionPath, 'node_modules', 'bru-access-module');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(nodeModulesDir, 'index.js'),
        `module.exports = {
          getEnvVar: function(name) { return bru.getEnvVar(name); },
          setVar: function(name, value) { bru.setVar(name, value); }
        };`
      );

      const script = `
        const bruModule = require('bru-access-module');
        const envValue = bruModule.getEnvVar('TEST_VAR');
        bruModule.setVar('result', envValue);
      `;

      const getEnvVarMock = jest.fn().mockReturnValue('test-value');
      const setVarMock = jest.fn();
      const context = {
        bru: {
          getEnvVar: getEnvVarMock,
          setVar: setVarMock
        },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(getEnvVarMock).toHaveBeenCalledWith('TEST_VAR');
      expect(setVarMock).toHaveBeenCalledWith('result', 'test-value');
    });

    it('should provide req object to npm modules', async () => {
      const nodeModulesDir = path.join(collectionPath, 'node_modules', 'req-access-module');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(nodeModulesDir, 'index.js'),
        `module.exports = {
          getUrl: function() { return req.getUrl(); },
          getMethod: function() { return req.getMethod(); },
          setHeader: function(name, value) { req.setHeader(name, value); }
        };`
      );

      const script = `
        const reqModule = require('req-access-module');
        const url = reqModule.getUrl();
        const method = reqModule.getMethod();
        reqModule.setHeader('X-Custom', 'value');
        bru.setVar('result', method + ':' + url);
      `;

      const setVarMock = jest.fn();
      const getUrlMock = jest.fn().mockReturnValue('https://api.example.com');
      const getMethodMock = jest.fn().mockReturnValue('POST');
      const setHeaderMock = jest.fn();
      const context = {
        bru: { setVar: setVarMock },
        req: {
          getUrl: getUrlMock,
          getMethod: getMethodMock,
          setHeader: setHeaderMock
        },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(getUrlMock).toHaveBeenCalled();
      expect(getMethodMock).toHaveBeenCalled();
      expect(setHeaderMock).toHaveBeenCalledWith('X-Custom', 'value');
      expect(setVarMock).toHaveBeenCalledWith('result', 'POST:https://api.example.com');
    });

    it('should provide res object to npm modules', async () => {
      const nodeModulesDir = path.join(collectionPath, 'node_modules', 'res-access-module');
      fs.mkdirSync(nodeModulesDir, { recursive: true });
      fs.writeFileSync(
        path.join(nodeModulesDir, 'index.js'),
        `module.exports = {
          getStatus: function() { return res.getStatus(); },
          getBody: function() { return res.getBody(); },
          getHeader: function(name) { return res.getHeader(name); }
        };`
      );

      const script = `
        const resModule = require('res-access-module');
        const status = resModule.getStatus();
        const body = resModule.getBody();
        const contentType = resModule.getHeader('content-type');
        bru.setVar('result', status + ':' + contentType + ':' + body.message);
      `;

      const context = {
        bru: { setVar: jest.fn() },
        res: {
          getStatus: jest.fn().mockReturnValue(200),
          getBody: jest.fn().mockReturnValue({ message: 'success' }),
          getHeader: jest.fn().mockReturnValue('application/json')
        },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.res.getStatus).toHaveBeenCalled();
      expect(context.res.getBody).toHaveBeenCalled();
      expect(context.res.getHeader).toHaveBeenCalledWith('content-type');
      expect(context.bru.setVar).toHaveBeenCalledWith('result', '200:application/json:success');
    });

    it('should provide bru, req, res to nested npm module dependencies', async () => {
      // Create parent module
      const parentDir = path.join(collectionPath, 'node_modules', 'parent-ctx-module');
      fs.mkdirSync(parentDir, { recursive: true });
      fs.writeFileSync(
        path.join(parentDir, 'index.js'),
        `const child = require('./child');
        module.exports = { childResult: child.getData() };`
      );
      // Create child module that accesses context
      fs.writeFileSync(
        path.join(parentDir, 'child.js'),
        `module.exports = {
          getData: function() {
            return {
              envVar: bru.getEnvVar('NESTED_VAR'),
              reqUrl: req.getUrl(),
              resStatus: res.getStatus()
            };
          }
        };`
      );

      const script = `
        const parent = require('parent-ctx-module');
        const data = parent.childResult;
        bru.setVar('result', data.envVar + '|' + data.reqUrl + '|' + data.resStatus);
      `;

      const getEnvVarMock = jest.fn().mockReturnValue('nested-value');
      const setVarMock = jest.fn();
      const getUrlMock = jest.fn().mockReturnValue('https://nested.example.com');
      const getStatusMock = jest.fn().mockReturnValue(201);
      const context = {
        bru: {
          getEnvVar: getEnvVarMock,
          setVar: setVarMock
        },
        req: {
          getUrl: getUrlMock
        },
        res: {
          getStatus: getStatusMock
        },
        console: console
      };

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(getEnvVarMock).toHaveBeenCalledWith('NESTED_VAR');
      expect(getUrlMock).toHaveBeenCalled();
      expect(getStatusMock).toHaveBeenCalled();
      expect(setVarMock).toHaveBeenCalledWith('result', 'nested-value|https://nested.example.com|201');
    });

    describe('CommonJS module patterns', () => {
      it('should handle module.exports = object pattern', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-object');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'module.exports = { foo: "bar", num: 42 };'
        );

        const script = `
          const mod = require('cjs-object');
          bru.setVar('result', mod.foo + '-' + mod.num);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'bar-42');
      });

      it('should handle module.exports = function pattern', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-function');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'module.exports = function(x) { return x * 2; };'
        );

        const script = `
          const double = require('cjs-function');
          bru.setVar('result', double(21));
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 42);
      });

      it('should handle module.exports = class pattern', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-class');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `class Calculator {
            constructor(val) { this.val = val; }
            add(x) { return this.val + x; }
          }
          module.exports = Calculator;`
        );

        const script = `
          const Calculator = require('cjs-class');
          const calc = new Calculator(10);
          bru.setVar('result', calc.add(5));
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 15);
      });

      it('should handle exports.property pattern', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-exports');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `exports.add = function(a, b) { return a + b; };
          exports.multiply = function(a, b) { return a * b; };
          exports.VERSION = '1.0.0';`
        );

        const script = `
          const math = require('cjs-exports');
          bru.setVar('result', math.add(2, 3) + '-' + math.multiply(4, 5) + '-' + math.VERSION);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', '5-20-1.0.0');
      });

      it('should handle mixed module.exports and exports pattern', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-mixed');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `// module.exports takes precedence
          exports.ignored = 'this will be ignored';
          module.exports = { actual: 'value' };`
        );

        const script = `
          const mod = require('cjs-mixed');
          bru.setVar('result', mod.actual + '-' + (mod.ignored || 'undefined'));
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'value-undefined');
      });
    });

    describe('File extension handling', () => {
      it('should load .cjs files as CommonJS', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-ext-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'package.json'),
          '{"name": "cjs-ext-module", "main": "index.cjs"}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.cjs'),
          'module.exports = { format: "cjs", value: 100 };'
        );

        const script = `
          const mod = require('cjs-ext-module');
          bru.setVar('result', mod.format + '-' + mod.value);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'cjs-100');
      });

      it('should fail when loading .mjs files (ES modules)', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'mjs-ext-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'package.json'),
          '{"name": "mjs-ext-module", "main": "index.mjs"}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.mjs'),
          'export default { format: "esm" };'
        );

        const script = `
          const mod = require('mjs-ext-module');
        `;

        const context = { console: console };

        await expect(
          runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
        ).rejects.toThrow();
      });

      it('should load the CommonJS entry of packages with a module-sync export', () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules');
        const files = {
          'esm.mjs': 'export default "esm";',
          'sync.cjs': 'module.exports = "sync";',
          'native.cjs': 'module.exports = "native";',
          'custom.cjs': 'module.exports = "custom";',
          'index.cjs': 'module.exports = "cjs";'
        };
        const makeDualPkg = (name, exports, extra = {}) =>
          makePkg(nodeModulesDir, name, { 'package.json': JSON.stringify({ name, exports, ...extra }), ...files });

        makeDualPkg('esm-sync', { 'module-sync': './esm.mjs', 'default': './index.cjs' });
        makeDualPkg('esm-type-module', { 'module-sync': './index.js', 'require': './index.cjs' }, { type: 'module' });
        fs.writeFileSync(path.join(nodeModulesDir, 'esm-type-module', 'index.js'), 'export default "esm";');
        makePkg(nodeModulesDir, 'parent', {
          'package.json': JSON.stringify({ name: 'parent', main: 'index.js' }),
          'index.js': 'module.exports = require("esm-sync");'
        });
        // module-sync can also point to CommonJS, which must be kept
        makeDualPkg('cjs-sync', { 'module-sync': './sync.cjs', 'default': './esm.mjs' });
        // A real syntax error must be reported, not hidden by the other entry
        makeDualPkg('broken', { 'module-sync': './broken.cjs', 'default': './index.cjs' });
        fs.writeFileSync(path.join(nodeModulesDir, 'broken', 'broken.cjs'), 'const value = ;');
        // Same name as a package bundled with Bruno, which must not replace it
        makeDualPkg('lodash', { 'module-sync': './sync.cjs' });
        // Only module-sync is left out, other active conditions still apply
        makeDualPkg('conditions', {
          'module-sync': './esm.mjs',
          'custom': './custom.cjs',
          'node-addons': './native.cjs',
          'default': './index.cjs'
        });

        // Jest replaces createRequire with its own resolver, which ignores module-sync, so run this in plain Node.
        const runner = `
          const { runScriptInNodeVm } = require(process.argv[1]);
          const names = process.argv[3].split(',');
          // Bruno itself may have loaded the package before, as it does with axios
          require('module').createRequire(process.argv[2] + '/package.json')('esm-sync');
          runScriptInNodeVm({
            script: 'console.log(names.map((name) => require(name)).join(" "))',
            context: { console, names },
            collectionPath: process.argv[2],
            scriptingConfig: {}
          }).catch((err) => {
            console.error(err);
            process.exitCode = 1;
          });
        `;
        const names = 'esm-sync,esm-type-module,parent,cjs-sync,lodash,conditions';
        const run = (nodeArgs = [], NODE_OPTIONS = '', packages = names) =>
          execFileSync(
            process.execPath,
            [...nodeArgs, '-e', runner, require.resolve('./index'), collectionPath, packages],
            { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, NODE_OPTIONS } }
          ).trim();

        expect(run()).toBe('cjs cjs cjs sync sync native');
        expect(run(['--no-addons'])).toBe('cjs cjs cjs sync sync cjs');
        expect(run(['--addons'], '--no-addons')).toBe('cjs cjs cjs sync sync native');
        expect(run(['--conditions=custom'])).toBe('cjs cjs cjs sync sync custom');
        expect(() => run([], '', 'broken')).toThrow('Error loading module broken: Unexpected token \';\'');
      });

      it('should load module with package.json main field', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'custom-main');
        fs.mkdirSync(path.join(nodeModulesDir, 'lib'), { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'package.json'),
          '{"name": "custom-main", "main": "lib/entry.js"}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'lib', 'entry.js'),
          'module.exports = { entry: "custom-main-lib" };'
        );

        const script = `
          const mod = require('custom-main');
          bru.setVar('result', mod.entry);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'custom-main-lib');
      });

      it('should require relative .cjs files within npm module', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'cjs-relative');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'helper.cjs'),
          'module.exports = { helperValue: "from-cjs" };'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'const helper = require("./helper.cjs"); module.exports = helper;'
        );

        const script = `
          const mod = require('cjs-relative');
          bru.setVar('result', mod.helperValue);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'from-cjs');
      });

      it('should load .json files directly', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'json-direct');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'package.json'),
          '{"name": "json-direct", "main": "data.json"}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'data.json'),
          '{"type": "json-main", "count": 42}'
        );

        const script = `
          const data = require('json-direct');
          bru.setVar('result', data.type + '-' + data.count);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'json-main-42');
      });
    });

    describe('JSON file handling', () => {
      it('should load JSON files from npm modules', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'json-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'config.json'),
          '{"name": "test-config", "version": "1.0.0", "enabled": true}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'const config = require("./config.json"); module.exports = config;'
        );

        const script = `
          const config = require('json-module');
          bru.setVar('result', config.name + '-' + config.version + '-' + config.enabled);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'test-config-1.0.0-true');
      });

      it('should handle nested JSON requires', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'nested-json');
        fs.mkdirSync(path.join(nodeModulesDir, 'data'), { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'data', 'schema.json'),
          '{"type": "object", "properties": {"id": {"type": "number"}}}'
        );
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'const schema = require("./data/schema.json"); module.exports = { schema };'
        );

        const script = `
          const mod = require('nested-json');
          bru.setVar('result', mod.schema.type + '-' + mod.schema.properties.id.type);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'object-number');
      });
    });

    describe('Node.js globals in npm modules', () => {
      it('should have access to Buffer', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'buffer-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `module.exports = {
            encode: function(str) { return Buffer.from(str).toString('base64'); },
            decode: function(b64) { return Buffer.from(b64, 'base64').toString('utf8'); }
          };`
        );

        const script = `
          const bufMod = require('buffer-module');
          const encoded = bufMod.encode('hello');
          const decoded = bufMod.decode(encoded);
          bru.setVar('result', encoded + '-' + decoded);
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'aGVsbG8=-hello');
      });

      it('should have access to URL and URLSearchParams', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'url-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `module.exports = {
            parseUrl: function(urlStr) {
              const url = new URL(urlStr);
              return url.hostname;
            },
            buildQuery: function(params) {
              const search = new URLSearchParams(params);
              return search.toString();
            }
          };`
        );

        const script = `
          const urlMod = require('url-module');
          bru.setVar('result', urlMod.parseUrl('https://example.com/path'));
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', 'example.com');
      });

      it('should have access to setTimeout/clearTimeout', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'timer-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          `module.exports = {
            hasTimers: function() {
              return typeof setTimeout === 'function' && typeof clearTimeout === 'function';
            }
          };`
        );

        const script = `
          const timerMod = require('timer-module');
          bru.setVar('result', timerMod.hasTimers());
        `;

        const context = {
          bru: { setVar: jest.fn() },
          console: console
        };

        await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

        expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
      });
    });

    describe('Error handling', () => {
      it('should throw error for non-existent module', async () => {
        const script = `
          const mod = require('non-existent-module-xyz');
        `;

        const context = { console: console };

        await expect(
          runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
        ).rejects.toThrow('Could not resolve module');
      });

      it('should throw error for module with syntax error', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'syntax-error-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'module.exports = { invalid syntax here'
        );

        const script = `
          const mod = require('syntax-error-module');
        `;

        const context = { console: console };

        await expect(
          runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
        ).rejects.toThrow();
      });

      it('should throw error for module with runtime error', async () => {
        const nodeModulesDir = path.join(collectionPath, 'node_modules', 'runtime-error-module');
        fs.mkdirSync(nodeModulesDir, { recursive: true });
        fs.writeFileSync(
          path.join(nodeModulesDir, 'index.js'),
          'throw new Error("Module initialization failed");'
        );

        const script = `
          const mod = require('runtime-error-module');
        `;

        const context = { console: console };

        await expect(
          runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
        ).rejects.toThrow('Module initialization failed');
      });
    });
  });

  describe('context isolation', () => {
    it('should have global pointing to isolated context (not host)', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      // global exists but points to isolated context, so global.bru should exist
      // process is a sanitized object in the isolated context
      const script = `bru.setVar('result', typeof global.bru === 'object' && typeof global.process === 'object')`;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should not have access to host fs module via globalThis', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const script = `bru.setVar('result', typeof globalThis.fs)`;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'undefined');
    });

    it('should throw ReferenceError for undeclared variables', async () => {
      const context = { console: console };

      const script = `const x = someUndeclaredVar`;

      await expect(
        runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} })
      ).rejects.toThrow('someUndeclaredVar is not defined');
    });

    it('should have access to context objects via globalThis', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        req: { url: 'http://test.com' },
        console: console
      };

      const script = `bru.setVar('result', typeof globalThis.req)`;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'object');
    });

    it('should have access to allowed globals like Buffer', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const script = `bru.setVar('result', typeof globalThis.Buffer)`;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'function');
    });

    it('should have access to process object with nextTick', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const script = `
        const hasSafeProps = typeof process.version === 'string' && typeof process.platform === 'string';
        const hasNextTick = typeof process.nextTick === 'function';
        bru.setVar('result', hasSafeProps && hasNextTick);
      `;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should work with Array.isArray across context boundaries', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const script = `
        const arr = [1, 2, 3];
        bru.setVar('result', Array.isArray(arr));
      `;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', true);
    });

    it('should have working Object methods', async () => {
      const context = {
        bru: { setVar: jest.fn() },
        console: console
      };

      const script = `
        const obj = { a: 1, b: 2 };
        bru.setVar('result', Object.keys(obj).join(','));
      `;

      await runScriptInNodeVm({ script, context, collectionPath, scriptingConfig: {} });

      expect(context.bru.setVar).toHaveBeenCalledWith('result', 'a,b');
    });
  });
});
