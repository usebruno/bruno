const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DIST_DIR = path.join(ROOT_DIR, 'packages', 'bruno-app', 'dist');
const DEFAULT_WEB_DIR = path.join(ROOT_DIR, 'packages', 'bruno-electron', 'web');

function assertNonEmptyFile(filePath, message) {
  if (!fs.existsSync(filePath)) {
    throw new Error(message);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(message);
  }
}

async function removeSourceMapFiles(directory) {
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await removeSourceMapFiles(entryPath);
    } else if (entry.isFile() && entry.name.endsWith('.map')) {
      await fs.promises.rm(entryPath, { force: true, maxRetries: 5, retryDelay: 100 });
      console.log(`${entryPath} has been successfully deleted.`);
    }
  }
}

async function rewriteHtmlStaticPaths(webDir) {
  const entries = await fs.promises.readdir(webDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.html')) {
      const filePath = path.join(webDir, entry.name);
      const content = await fs.promises.readFile(filePath, 'utf8');
      // Issue #10043: Boundary-anchored regex avoids corrupting external https://.../static/ URLs or already-rewritten ./static/
      const updated = content.replace(/(^|["'(=\s])\/static\//g, '$1./static/');
      if (updated !== content) {
        await fs.promises.writeFile(filePath, updated);
      }
    }
  }
}

async function rewriteCssFontPaths(webDir) {
  const cssDir = path.join(webDir, 'static', 'css');
  if (!fs.existsSync(cssDir)) {
    return;
  }
  const entries = await fs.promises.readdir(cssDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.css')) {
      const filePath = path.join(cssDir, entry.name);
      const content = await fs.promises.readFile(filePath, 'utf8');
      const updated = content.replace(/(^|["'(=\s])\/static\/font/g, '$1../../static/font');
      if (updated !== content) {
        await fs.promises.writeFile(filePath, updated);
      }
    }
  }
}

// Issue #10043: Verify dist/index.html before wiping web/ so missing frontend builds never produce an empty web directory
async function stageElectronWeb({ srcDir = DEFAULT_DIST_DIR, destDir = DEFAULT_WEB_DIR } = {}) {
  const resolvedSrc = path.resolve(srcDir);
  const resolvedDest = path.resolve(destDir);
  const srcIndexHtml = path.join(resolvedSrc, 'index.html');

  assertNonEmptyFile(
    srcIndexHtml,
    `Missing built frontend entry point at ${srcIndexHtml}. Run \`npm run build:web\` before staging Electron.`
  );

  await fs.promises.rm(resolvedDest, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100
  });
  await fs.promises.mkdir(resolvedDest, { recursive: true });
  await fs.promises.cp(resolvedSrc, resolvedDest, { recursive: true });

  await rewriteHtmlStaticPaths(resolvedDest);
  await rewriteCssFontPaths(resolvedDest);
  await removeSourceMapFiles(resolvedDest);

  const destIndexHtml = path.join(resolvedDest, 'index.html');
  assertNonEmptyFile(
    destIndexHtml,
    `Staged Electron web entry point is missing or empty at ${destIndexHtml}.`
  );

  console.log(`Staged ${resolvedSrc} -> ${resolvedDest}`);
  return { srcDir: resolvedSrc, destDir: resolvedDest, indexHtml: destIndexHtml };
}

if (require.main === module) {
  stageElectronWeb().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = {
  ROOT_DIR,
  DEFAULT_DIST_DIR,
  DEFAULT_WEB_DIR,
  stageElectronWeb,
  removeSourceMapFiles
};
