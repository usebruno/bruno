const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const asar = require('@electron/asar');
const { PlatformPackager } = require('app-builder-lib');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const STAGE_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'stage-electron-web.js');
const BUILD_ELECTRON_JS_PATH = path.join(REPO_ROOT, 'scripts', 'build-electron.js');
const BUILD_ELECTRON_SH_PATH = path.join(REPO_ROOT, 'scripts', 'build-electron.sh');
const BUILD_SNAP_SH_PATH = path.join(REPO_ROOT, 'scripts', 'build-snap-local.sh');
const ELECTRON_BUILDER_CONFIG_PATH = path.join(REPO_ROOT, 'packages', 'bruno-electron', 'electron-builder-config.js');
const ELECTRON_PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'packages', 'bruno-electron', 'package.json');
const APP_PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'packages', 'bruno-app', 'package.json');
const ROOT_PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');

describe('build and web staging pipeline', () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-build-staging-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  describe('stageElectronWeb (scripts/stage-electron-web.js)', () => {
    const loadStageModule = () => require(STAGE_SCRIPT_PATH);

    it('exports expected staging helpers and default paths', () => {
      const mod = loadStageModule();
      expect(typeof mod.stageElectronWeb).toBe('function');
      expect(typeof mod.removeSourceMapFiles).toBe('function');
      expect(mod.ROOT_DIR).toBe(REPO_ROOT);
      expect(mod.DEFAULT_DIST_DIR).toBe(path.join(REPO_ROOT, 'packages', 'bruno-app', 'dist'));
      expect(mod.DEFAULT_WEB_DIR).toBe(path.join(REPO_ROOT, 'packages', 'bruno-electron', 'web'));
    });

    it.each([
      [
        'srcDir is missing',
        (srcDir) => {
          fs.rmSync(srcDir, { recursive: true, force: true });
        }
      ],
      [
        'dist lacks index.html',
        (srcDir) => {
          fs.mkdirSync(srcDir, { recursive: true });
          fs.writeFileSync(path.join(srcDir, 'bundle.js'), 'console.log(1);');
        }
      ],
      [
        'dist/index.html is empty',
        (srcDir) => {
          fs.mkdirSync(srcDir, { recursive: true });
          fs.writeFileSync(path.join(srcDir, 'index.html'), '');
        }
      ]
    ])('fails fast without wiping destDir when %s', async (_label, setupSrc) => {
      const { stageElectronWeb } = loadStageModule();
      const srcDir = path.join(tmpRoot, 'dist');
      const destDir = path.join(tmpRoot, 'web');
      const sentinelFile = path.join(destDir, 'sentinel.txt');

      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(sentinelFile, 'keep-me');
      setupSrc(srcDir);

      await expect(stageElectronWeb({ srcDir, destDir })).rejects.toThrow();
      expect(fs.existsSync(sentinelFile)).toBe(true);
      expect(fs.readFileSync(sentinelFile, 'utf8')).toBe('keep-me');
    });

    it('stages dist to web, rewrites /static/ and /static/font idempotently, clears stale files, and removes nested .map files', async () => {
      const { stageElectronWeb } = loadStageModule();
      const srcDir = path.join(tmpRoot, 'dist');
      const destDir = path.join(tmpRoot, 'web');

      fs.mkdirSync(path.join(srcDir, 'static', 'css'), { recursive: true });
      fs.mkdirSync(path.join(srcDir, 'static', 'js'), { recursive: true });
      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(path.join(destDir, 'stale.txt'), 'old');

      fs.writeFileSync(
        path.join(srcDir, 'index.html'),
        [
          '<!doctype html>',
          '<html><head>',
          '<link rel="stylesheet" href="/static/css/app.css">',
          '<script src="/static/js/app.js"></script>',
          '<img src="https://cdn.example.com/static/logo.png">',
          '</head><body></body></html>'
        ].join('\n')
      );
      fs.writeFileSync(
        path.join(srcDir, 'static', 'css', 'app.css'),
        [
          '@font-face { src: url(/static/font/inter.woff2); }',
          '.remote { background: url("https://cdn.example.com/static/font/remote.woff2"); }'
        ].join('\n')
      );
      fs.writeFileSync(path.join(srcDir, 'static', 'js', 'app.js'), 'console.log("ok");');
      fs.writeFileSync(path.join(srcDir, 'root.js.map'), '{}');
      fs.writeFileSync(path.join(srcDir, 'static', 'css', 'app.css.map'), '{}');
      fs.writeFileSync(path.join(srcDir, 'static', 'js', 'app.js.map'), '{}');

      await stageElectronWeb({ srcDir, destDir });

      expect(fs.existsSync(path.join(destDir, 'stale.txt'))).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'root.js.map'))).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'static', 'css', 'app.css.map'))).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'static', 'js', 'app.js.map'))).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'static', 'js', 'app.js'))).toBe(true);

      const stagedHtml = fs.readFileSync(path.join(destDir, 'index.html'), 'utf8');
      expect(stagedHtml).toContain('href="./static/css/app.css"');
      expect(stagedHtml).toContain('src="./static/js/app.js"');
      expect(stagedHtml).toContain('src="https://cdn.example.com/static/logo.png"');

      const stagedCss = fs.readFileSync(path.join(destDir, 'static', 'css', 'app.css'), 'utf8');
      expect(stagedCss).toContain('url(../../static/font/inter.woff2)');
      expect(stagedCss).toContain('url("https://cdn.example.com/static/font/remote.woff2")');

      // Re-staging already-rewritten content must remain idempotent
      fs.writeFileSync(path.join(srcDir, 'index.html'), stagedHtml);
      fs.writeFileSync(path.join(srcDir, 'static', 'css', 'app.css'), stagedCss);
      await stageElectronWeb({ srcDir, destDir });

      expect(fs.readFileSync(path.join(destDir, 'index.html'), 'utf8')).toBe(stagedHtml);
      expect(fs.readFileSync(path.join(destDir, 'static', 'css', 'app.css'), 'utf8')).toBe(stagedCss);
    });
  });

  describe('scripts/build-electron.js', () => {
    const loadBuildElectron = (spawnImpl) => {
      const originalCwd = process.cwd();
      const isolatedCwd = path.join(tmpRoot, 'isolated-cwd');
      fs.mkdirSync(isolatedCwd, { recursive: true });
      process.chdir(isolatedCwd);

      let mod;
      let spawnMock;
      try {
        jest.isolateModules(() => {
          spawnMock = jest.fn(spawnImpl || (() => {
            const emitter = new EventEmitter();
            process.nextTick(() => emitter.emit('exit', 0));
            return emitter;
          }));
          jest.doMock('child_process', () => ({
            ...jest.requireActual('child_process'),
            spawn: spawnMock
          }));
          mod = require(BUILD_ELECTRON_JS_PATH);
        });
      } finally {
        process.chdir(originalCwd);
      }
      return { mod, spawnMock };
    };

    it('exports main, resolveTarget, and execCommandWithOutput', () => {
      const { mod } = loadBuildElectron();
      expect(typeof mod.main).toBe('function');
      expect(typeof mod.resolveTarget).toBe('function');
      expect(typeof mod.execCommandWithOutput).toBe('function');
    });

    it('execCommandWithOutput resolves on exit 0, rejects on non-zero exit, and rejects on spawn error', async () => {
      const ok = loadBuildElectron(() => {
        const emitter = new EventEmitter();
        process.nextTick(() => emitter.emit('exit', 0));
        return emitter;
      });
      await expect(ok.mod.execCommandWithOutput('npm', ['run', 'dist:deb'])).resolves.toBeUndefined();
      expect(ok.spawnMock).toHaveBeenCalledWith(
        'npm',
        ['run', 'dist:deb'],
        expect.objectContaining({
          cwd: REPO_ROOT,
          stdio: 'inherit',
          shell: process.platform === 'win32'
        })
      );

      const failExit = loadBuildElectron(() => {
        const emitter = new EventEmitter();
        process.nextTick(() => emitter.emit('exit', 1));
        return emitter;
      });
      await expect(failExit.mod.execCommandWithOutput('npm', ['run', 'dist:deb'])).rejects.toThrow(/exited with (?:code )?1/);

      const failError = loadBuildElectron(() => {
        const emitter = new EventEmitter();
        process.nextTick(() => emitter.emit('error', new Error('spawn failed')));
        return emitter;
      });
      await expect(failError.mod.execCommandWithOutput('npm', ['run', 'dist:deb'])).rejects.toThrow('spawn failed');
    });

    it.each([
      ['mac', 'darwin', 'mac'],
      ['win', 'win32', 'win'],
      ['linux', 'linux', 'linux'],
      ['deb', 'linux', 'deb'],
      ['rpm', 'linux', 'rpm'],
      ['snap', 'linux', 'snap'],
      [undefined, 'linux', 'linux'],
      [undefined, 'darwin', 'mac'],
      [undefined, 'win32', 'win'],
      [undefined, 'freebsd', 'linux']
    ])('resolveTarget(%s, %s) resolves to %s', (targetArg, platform, expected) => {
      const { mod } = loadBuildElectron();
      expect(mod.resolveTarget(targetArg, platform)).toBe(expected);
    });

    it.each([
      ['invalid-target', 'linux'],
      ['exe', 'win32']
    ])('resolveTarget(%s, %s) rejects unsupported target', (targetArg, platform) => {
      const { mod } = loadBuildElectron();
      expect(() => mod.resolveTarget(targetArg, platform)).toThrow();
    });

    it('main rejects without invoking exec or wiping outDir/destDir when dist is missing', async () => {
      const { mod } = loadBuildElectron();
      const srcDir = path.join(tmpRoot, 'missing-dist');
      const destDir = path.join(tmpRoot, 'web');
      const outDir = path.join(tmpRoot, 'out');
      const webSentinel = path.join(destDir, 'web-sentinel.txt');
      const outSentinel = path.join(outDir, 'out-sentinel.txt');
      const execMock = jest.fn();

      fs.mkdirSync(destDir, { recursive: true });
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(webSentinel, 'keep-web');
      fs.writeFileSync(outSentinel, 'keep-out');

      await expect(
        mod.main({ targetArg: 'deb', srcDir, destDir, outDir, exec: execMock })
      ).rejects.toThrow();
      expect(execMock).not.toHaveBeenCalled();
      expect(fs.existsSync(webSentinel)).toBe(true);
      expect(fs.existsSync(outSentinel)).toBe(true);
    });

    it('main cleans outDir, stages web, and invokes npm run dist:deb --workspace=packages/bruno-electron', async () => {
      const { mod } = loadBuildElectron();
      const srcDir = path.join(tmpRoot, 'dist');
      const destDir = path.join(tmpRoot, 'web');
      const outDir = path.join(tmpRoot, 'out');
      const execMock = jest.fn().mockResolvedValue(undefined);

      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'index.html'), '<html><script src="/static/app.js"></script></html>');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'old-artifact.deb'), 'stale');

      await mod.main({ targetArg: 'deb', srcDir, destDir, outDir, exec: execMock });

      expect(fs.existsSync(outDir)).toBe(false);
      expect(fs.readFileSync(path.join(destDir, 'index.html'), 'utf8')).toContain('./static/app.js');
      expect(execMock).toHaveBeenCalledTimes(1);
      expect(execMock).toHaveBeenCalledWith('npm', ['run', 'dist:deb', '--workspace=packages/bruno-electron']);
    });
  });

  if (process.platform !== 'win32') {
    describe('scripts/build-electron.sh', () => {
      it('passes bash -n syntax check and delegates staging via fail-fast stage-electron-web.js', () => {
        const res = spawnSync('bash', ['-n', BUILD_ELECTRON_SH_PATH], {
          cwd: tmpRoot,
          encoding: 'utf8'
        });
        expect(res.status).toBe(0);

        const scriptContent = fs.readFileSync(BUILD_ELECTRON_SH_PATH, 'utf8');
        expect(scriptContent).toContain('set -euo pipefail');
        expect(scriptContent).toContain('scripts/stage-electron-web.js');
      });

      it.each([
        ['missing target', []],
        ['invalid target', ['invalid-target']]
      ])('exits with status 1 and writes to stderr on %s', (_label, args) => {
        const res = spawnSync('bash', [BUILD_ELECTRON_SH_PATH, ...args], {
          cwd: tmpRoot,
          encoding: 'utf8'
        });
        expect(res.status).toBe(1);
        expect(res.stderr).toMatch(/valid build distribution type/);
      });
    });

    describe('scripts/build-snap-local.sh', () => {
      it('passes bash -n and checks dist/index.html and stage-electron-web.js', () => {
        const syntaxRes = spawnSync('bash', ['-n', BUILD_SNAP_SH_PATH], {
          cwd: tmpRoot,
          encoding: 'utf8'
        });
        expect(syntaxRes.status).toBe(0);

        const scriptContent = fs.readFileSync(BUILD_SNAP_SH_PATH, 'utf8');
        expect(scriptContent).toContain('packages/bruno-app/dist/index.html');
        expect(scriptContent).toContain('scripts/stage-electron-web.js');
      });
    });
  }

  describe('packages/bruno-electron packaging & hooks', () => {
    it('all pack and dist:* scripts in packages/bruno-electron/package.json include --config electron-builder-config.js', () => {
      const pkg = JSON.parse(fs.readFileSync(ELECTRON_PACKAGE_JSON_PATH, 'utf8'));
      const packagingScripts = Object.entries(pkg.scripts).filter(
        ([name]) => name === 'pack' || name.startsWith('dist:')
      );
      expect(packagingScripts.length).toBeGreaterThan(0);
      for (const [, cmd] of packagingScripts) {
        expect(cmd).toContain('--config electron-builder-config.js');
      }
    });

    describe('electron-builder-config.js beforePack', () => {
      const loadConfig = () => require(ELECTRON_BUILDER_CONFIG_PATH);

      it('fails when web/index.html is missing', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'app-missing');
        fs.mkdirSync(appDir, { recursive: true });

        expect(typeof config.beforePack).toBe('function');
        await expect(config.beforePack({ appDir })).rejects.toThrow();
      });

      it('fails when web/index.html is empty', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'app-empty');
        fs.mkdirSync(path.join(appDir, 'web'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'web', 'index.html'), '');

        expect(typeof config.beforePack).toBe('function');
        await expect(config.beforePack({ appDir })).rejects.toThrow();
      });

      it('passes when web/index.html is non-empty', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'app-valid');
        fs.mkdirSync(path.join(appDir, 'web'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'web', 'index.html'), '<html></html>');

        expect(typeof config.beforePack).toBe('function');
        await expect(config.beforePack({ appDir })).resolves.toBeUndefined();
      });
    });

    describe('electron-builder-config.js afterPack', () => {
      const loadConfig = () => require(ELECTRON_BUILDER_CONFIG_PATH);

      const createContext = (appDir, appOutDir, isAsar) => ({
        appOutDir,
        electronPlatformName: 'linux',
        packager: {
          info: { appDir },
          config: { asar: isAsar },
          getResourcesDir: (dir) => path.join(dir, 'resources'),
          checkFileInPackage: PlatformPackager.prototype.checkFileInPackage
        }
      });

      it('fails when web/index.html is missing inside real app.asar archive', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'asar-src-missing');
        const appOutDir = path.join(tmpRoot, 'out-asar-missing');
        const resourcesDir = path.join(appOutDir, 'resources');

        fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'bruno', main: 'src/index.js' }));
        fs.writeFileSync(path.join(appDir, 'src', 'index.js'), 'module.exports = {};');
        fs.mkdirSync(resourcesDir, { recursive: true });

        await asar.createPackage(appDir, path.join(resourcesDir, 'app.asar'));

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, true))).rejects.toThrow();
      });

      it('fails when web/index.html inside real app.asar archive is empty', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'asar-src-empty');
        const appOutDir = path.join(tmpRoot, 'out-asar-empty');
        const resourcesDir = path.join(appOutDir, 'resources');

        fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
        fs.mkdirSync(path.join(appDir, 'web'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'bruno', main: 'src/index.js' }));
        fs.writeFileSync(path.join(appDir, 'src', 'index.js'), 'module.exports = {};');
        fs.writeFileSync(path.join(appDir, 'web', 'index.html'), '');
        fs.mkdirSync(resourcesDir, { recursive: true });

        await asar.createPackage(appDir, path.join(resourcesDir, 'app.asar'));

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, true))).rejects.toThrow();
      });

      it('passes when web/index.html is present inside real app.asar archive', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'asar-src-valid');
        const appOutDir = path.join(tmpRoot, 'out-asar-valid');
        const resourcesDir = path.join(appOutDir, 'resources');

        fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
        fs.mkdirSync(path.join(appDir, 'web'), { recursive: true });
        fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'bruno', main: 'src/index.js' }));
        fs.writeFileSync(path.join(appDir, 'src', 'index.js'), 'module.exports = {};');
        fs.writeFileSync(path.join(appDir, 'web', 'index.html'), '<html><body>Bruno</body></html>');
        fs.mkdirSync(resourcesDir, { recursive: true });

        await asar.createPackage(appDir, path.join(resourcesDir, 'app.asar'));

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, true))).resolves.toBeUndefined();
      });

      it('fails when unpacked resources/app/web/index.html is missing', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'unpacked-src-missing');
        const appOutDir = path.join(tmpRoot, 'out-unpacked-missing');
        const unpackedAppDir = path.join(appOutDir, 'resources', 'app');

        fs.mkdirSync(unpackedAppDir, { recursive: true });

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, false))).rejects.toThrow();
      });

      it('fails when unpacked resources/app/web/index.html is empty', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'unpacked-src-empty');
        const appOutDir = path.join(tmpRoot, 'out-unpacked-empty');
        const unpackedWebDir = path.join(appOutDir, 'resources', 'app', 'web');

        fs.mkdirSync(unpackedWebDir, { recursive: true });
        fs.writeFileSync(path.join(unpackedWebDir, 'index.html'), '');

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, false))).rejects.toThrow();
      });

      it('passes when unpacked resources/app/web/index.html is non-empty', async () => {
        const config = loadConfig();
        const appDir = path.join(tmpRoot, 'unpacked-src-valid');
        const appOutDir = path.join(tmpRoot, 'out-unpacked-valid');
        const unpackedWebDir = path.join(appOutDir, 'resources', 'app', 'web');

        fs.mkdirSync(unpackedWebDir, { recursive: true });
        fs.writeFileSync(path.join(unpackedWebDir, 'index.html'), '<html></html>');

        expect(typeof config.afterPack).toBe('function');
        await expect(config.afterPack(createContext(appDir, appOutDir, false))).resolves.toBeUndefined();
      });
    });
  });

  describe('producer script invariants (packages/bruno-app/package.json & root package.json)', () => {
    it('packages/bruno-app/package.json defines prebuild, prebuild:benchmark, and INIT_CWD-safe generate:script-api-manifest', () => {
      const appPkg = JSON.parse(fs.readFileSync(APP_PACKAGE_JSON_PATH, 'utf8'));
      const scripts = appPkg.scripts;

      expect(scripts['generate:script-api-manifest']).toBeDefined();
      expect(scripts['generate:script-api-manifest']).not.toContain('npm --prefix');
      expect(scripts.prebuild).toContain('generate:script-api-manifest');
      expect(scripts['prebuild:benchmark']).toContain('generate:script-api-manifest');
      expect(scripts['prebuild-storybook']).toContain('generate:script-api-manifest');
      expect(scripts['prebuild-storybook']).not.toContain('npm --prefix');
    });

    it('root package.json wires generate:script-api-manifest, build:web, and build-electron.js across electron targets', () => {
      const rootPkg = JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON_PATH, 'utf8'));
      const scripts = rootPkg.scripts;

      expect(scripts['build:web']).toContain('generate:script-api-manifest');
      expect(scripts['build:web']).toContain('npm run build --workspace=packages/bruno-app');

      expect(scripts['build:electron']).toContain('build:web');
      expect(scripts['build:electron']).toContain('scripts/build-electron.js');

      expect(scripts['build:electron:benchmark']).toContain('generate:script-api-manifest');
      expect(scripts['build:electron:benchmark']).toContain('build:benchmark');
      expect(scripts['build:electron:benchmark']).toContain('scripts/build-electron.js');

      for (const target of ['mac', 'win', 'linux', 'deb', 'rpm', 'snap']) {
        const script = scripts[`build:electron:${target}`];
        expect(script).toContain('build:web');
        expect(script).toContain('scripts/build-electron.js');
        expect(script).toContain(target);
        expect(script).not.toContain('build-electron.sh');
      }
    });
  });
});
