'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { copyDistToElectronWeb } = require('./build-with-fixture');

const REAL_ELECTRON_WEB = path.resolve(__dirname, '../../../bruno-electron/web');

describe('build-with-fixture copyDistToElectronWeb', () => {
  let tmpRoot;
  let hadElectronWeb;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-build-fixture-'));
    hadElectronWeb = fs.existsSync(REAL_ELECTRON_WEB);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    if (!hadElectronWeb && fs.existsSync(REAL_ELECTRON_WEB)) {
      fs.rmSync(REAL_ELECTRON_WEB, { recursive: true, force: true });
    }
  });

  it('fails fast with Missing built frontend entry point when dist/index.html is missing', async () => {
    const srcDir = path.join(tmpRoot, 'dist');
    const destDir = path.join(tmpRoot, 'web');
    const sentinel = path.join(destDir, 'sentinel.txt');

    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(sentinel, 'preserve');

    await expect(copyDistToElectronWeb({ srcDir, destDir })).rejects.toThrow(
      /Missing built frontend entry point/
    );
    expect(fs.existsSync(sentinel)).toBe(true);
  });

  it('stages dist to web with ./static/ rewrites when dist/index.html exists', async () => {
    const srcDir = path.join(tmpRoot, 'dist');
    const destDir = path.join(tmpRoot, 'web');

    fs.mkdirSync(path.join(srcDir, 'static', 'css'), { recursive: true });
    fs.writeFileSync(
      path.join(srcDir, 'index.html'),
      [
        '<!doctype html>',
        '<html><head>',
        '<link rel="stylesheet" href="/static/css/main.css">',
        '<script src="/static/js/main.js"></script>',
        '<img src="https://cdn.example.com/static/ai.png">',
        '</head><body></body></html>'
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(srcDir, 'static', 'css', 'main.css'),
      'body { src: url(/static/font/inter.woff2); }'
    );
    fs.writeFileSync(path.join(srcDir, 'bundle.js.map'), '{}');

    await copyDistToElectronWeb({ srcDir, destDir });

    const html = fs.readFileSync(path.join(destDir, 'index.html'), 'utf8');
    expect(html).toContain('href="./static/css/main.css"');
    expect(html).toContain('src="./static/js/main.js"');
    expect(html).toContain('src="https://cdn.example.com/static/ai.png"');

    const css = fs.readFileSync(path.join(destDir, 'static', 'css', 'main.css'), 'utf8');
    expect(css).toContain('url(../../static/font/inter.woff2)');
    expect(fs.existsSync(path.join(destDir, 'bundle.js.map'))).toBe(false);
  });
});
