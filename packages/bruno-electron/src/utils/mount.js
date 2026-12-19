const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { posixifyPath } = require('./filesystem');

const DENY_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '.bruno']);
const DEFAULT_DENYLIST = ['**/.DS_Store', '**/Thumbs.db'];

const sha256 = (input) => crypto.createHash('sha256').update(input).digest('hex');
const hashFile = (absPath) => sha256(fs.readFileSync(absPath));
const hashFileAsync = async (absPath) => sha256(await fs.promises.readFile(absPath));
const idForAbsolutePath = (absolutePath) => sha256(posixifyPath(absolutePath)).slice(0, 21);
const uidForSeed = (seed) => sha256(seed).slice(0, 21);

// null when absolutePath is not inside root
const relativePathWithin = (root, absolutePath) => {
  const relativePath = path.relative(root, absolutePath);
  const escapesRoot = relativePath === '..' || relativePath.startsWith(`..${path.sep}`);
  return escapesRoot || path.isAbsolute(relativePath) ? null : relativePath;
};

const resolveDenylist = (patterns) => [...DEFAULT_DENYLIST, ...(patterns || [])];

const GLOB_METACHAR = /[*?[\]{}]/;

// Plain folder names are prefixes, same as the watcher. Globs stay path.matchesGlob
// on the path itself: stripping a trailing slash turns `**/` into `**`.
const matchesPlainPrefix = (relativePathPosix, patterns) => {
  for (const pattern of patterns) {
    const raw = posixifyPath(pattern);
    if (!raw || GLOB_METACHAR.test(raw)) continue;
    const folder = raw.replace(/\/+$/, '');
    if (!folder) continue;
    if (relativePathPosix === folder || relativePathPosix.startsWith(`${folder}/`)) return true;
  }
  return false;
};

// compileDenylist matches the same paths, compiled once per walk; change both together (mount.spec.js checks them)
const isDenied = (relativePathPosix, patterns) => {
  if (matchesPlainPrefix(relativePathPosix, patterns)) return true;
  for (const pattern of patterns) {
    const raw = posixifyPath(pattern);
    if (!raw || !GLOB_METACHAR.test(raw)) continue;
    if (path.matchesGlob(relativePathPosix, raw)) return true;
  }
  return false;
};

const walk = (root, denylist) => {
  const out = [];
  const visited = new Set();
  const visit = (absDir, relDir) => {
    let canonicalDir;
    try {
      canonicalDir = fs.realpathSync(absDir);
    } catch (err) {
      return;
    }
    if (visited.has(canonicalDir)) return;
    visited.add(canonicalDir);

    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      const childAbs = path.join(absDir, entry.name);
      const childRel = relDir ? path.join(relDir, entry.name) : entry.name;

      let isDir = entry.isDirectory();
      let isFile = entry.isFile();

      if (entry.isSymbolicLink()) {
        try {
          const stat = fs.statSync(childAbs);
          isDir = stat.isDirectory();
          isFile = stat.isFile();
        } catch (err) {
          continue;
        }
      }

      if (isDir) {
        if (DENY_DIRS.has(entry.name)) continue;
        if (matchesPlainPrefix(posixifyPath(childRel), denylist)) continue;
        visit(childAbs, childRel);
      } else if (isFile) {
        if (isDenied(posixifyPath(childRel), denylist)) continue;
        out.push({ relativePath: childRel, absolutePath: childAbs });
      }
    }
  };
  visit(root, '');
  return out;
};

// Matches `**/<name>` literals; path.matchesGlob skips dot-prefixed folders for `**`.
const LITERAL_BASENAME_GLOB = /^\*\*\/(?!\.+$)([\w.\- ]+)$/;

// Same matching as isDenied and matchesPlainPrefix, with the patterns sorted once for a whole walk
const compileDenylist = (patterns) => {
  const folders = [];
  const basenames = new Set();
  const globs = [];
  for (const pattern of patterns) {
    const raw = posixifyPath(pattern);
    if (!raw) continue;
    if (!GLOB_METACHAR.test(raw)) {
      const folder = raw.replace(/\/+$/, '');
      if (folder) folders.push(folder);
      continue;
    }
    const literal = LITERAL_BASENAME_GLOB.exec(raw);
    if (literal) basenames.add(literal[1]);
    else globs.push(raw);
  }

  const deniesFolder = (relativePathPosix) => {
    for (const folder of folders) {
      if (relativePathPosix === folder || relativePathPosix.startsWith(`${folder}/`)) return true;
    }
    return false;
  };
  // a name may hold a backslash, which posixifyPath turns into a folder separator as walk does
  const deniesFile = (relativePathPosix, name, underDotFolder) => {
    if (deniesFolder(relativePathPosix)) return true;
    if (name.includes('\\')) {
      const slash = relativePathPosix.lastIndexOf('/');
      underDotFolder = /(^|\/)\./.test(relativePathPosix.slice(0, slash));
      name = relativePathPosix.slice(slash + 1);
    }
    if (!underDotFolder && basenames.has(name)) return true;
    for (const glob of globs) {
      if (path.matchesGlob(relativePathPosix, glob)) return true;
    }
    return false;
  };
  return { deniesFolder, deniesFile };
};

const joinChild = (dir, name) => {
  if (dir === '.') return name;
  return dir.endsWith(path.sep) ? `${dir}${name}` : `${dir}${path.sep}${name}`;
};

const followLink = async (linkPath) => {
  let stat;
  try {
    stat = await fs.promises.stat(linkPath);
  } catch (err) {
    return null;
  }
  if (!stat.isDirectory()) return { isDirectory: false, isFile: stat.isFile() };
  try {
    return { isDirectory: true, canonicalDir: await fs.promises.realpath(linkPath) };
  } catch (err) {
    return { isDirectory: true, canonicalDir: null };
  }
};

// Reads every subfolder and symlink of a folder at once, then claims and descends into them in the same
// depth-first order as walk, so a folder reached twice is indexed under the same path walk would give it.
// Only root and symlinks need realpath; plain subdirectories inherit their parent's canonical path.
const walkAsync = async (root, denylist) => {
  const deny = compileDenylist(denylist);
  const files = [];
  const visited = new Set();
  const normalizedRoot = path.normalize(root);

  // read ahead; a read is only awaited, and its error only thrown, if walk would read that folder too
  const readAhead = (promise) => {
    promise.catch(() => {});
    return promise;
  };

  const visit = async (absDir, canonicalDir, relDir, relDirPosix, underDotFolder, listing) => {
    if (visited.has(canonicalDir)) return;
    visited.add(canonicalDir);

    const entries = await listing;
    const children = [];
    for (const entry of entries) {
      const { name } = entry;
      const child = {
        name,
        abs: joinChild(absDir, name),
        rel: relDir ? `${relDir}${path.sep}${name}` : name,
        relPosix: relDirPosix ? `${relDirPosix}/${posixifyPath(name)}` : posixifyPath(name)
      };
      if (entry.isSymbolicLink()) {
        children.push({ ...child, link: readAhead(followLink(child.abs)) });
      } else if (entry.isDirectory()) {
        if (DENY_DIRS.has(name) || deny.deniesFolder(child.relPosix)) continue;
        children.push({ ...child, listing: readAhead(fs.promises.readdir(child.abs, { withFileTypes: true })) });
      } else if (entry.isFile()) {
        if (deny.deniesFile(child.relPosix, name, underDotFolder)) continue;
        children.push({ ...child, isFile: true });
      }
    }

    for (const child of children) {
      const underDot = underDotFolder || child.name.startsWith('.') || child.name.includes('\\.');
      if (child.isFile) {
        files.push({ relativePath: child.rel, absolutePath: child.abs });
      } else if (child.listing) {
        await visit(child.abs, joinChild(canonicalDir, child.name), child.rel, child.relPosix, underDot, child.listing);
      } else {
        const link = await child.link;
        if (!link) continue;
        if (link.isDirectory) {
          if (!link.canonicalDir || DENY_DIRS.has(child.name) || deny.deniesFolder(child.relPosix)) continue;
          if (visited.has(link.canonicalDir)) continue;
          const listing = fs.promises.readdir(child.abs, { withFileTypes: true });
          await visit(child.abs, link.canonicalDir, child.rel, child.relPosix, underDot, listing);
        } else if (link.isFile && !deny.deniesFile(child.relPosix, child.name, underDotFolder)) {
          files.push({ relativePath: child.rel, absolutePath: child.abs });
        }
      }
    }
  };

  let canonicalRoot;
  try {
    canonicalRoot = await fs.promises.realpath(normalizedRoot);
  } catch (err) {
    return [];
  }
  await visit(normalizedRoot, canonicalRoot, '', '', false, fs.promises.readdir(normalizedRoot, { withFileTypes: true }));
  return files;
};

const COLLECTION_ROOT_BASENAMES = new Set(['collection.bru', 'collection.yml', 'collection.yaml', 'opencollection.yml']);
const FOLDER_ROOT_BASENAMES = new Set(['folder.bru', 'folder.yml', 'folder.yaml']);
const BRUNO_CONFIG_BASENAME = 'bruno.json';
const ENVIRONMENTS_DIR = 'environments';

const defaultClassify = (relativePath) => {
  const basename = path.basename(relativePath);
  const dirname = path.dirname(relativePath);
  const segments = dirname === '.' || dirname === '' ? [] : dirname.split(path.sep).filter(Boolean);

  if (basename === BRUNO_CONFIG_BASENAME && segments.length === 0) {
    return { format: 'json', type: 'config' };
  }

  const ext = path.extname(basename).slice(1).toLowerCase();
  let format;
  if (ext === 'bru') format = 'bru';
  else if (ext === 'yml' || ext === 'yaml') format = 'yml';
  else return null;

  if (COLLECTION_ROOT_BASENAMES.has(basename) && segments.length === 0) {
    return { format, type: 'collection' };
  }
  if (FOLDER_ROOT_BASENAMES.has(basename)) {
    return { format, type: 'folder' };
  }
  if (segments[0] === ENVIRONMENTS_DIR && segments.length === 1) {
    return { format, type: 'environment' };
  }
  return { format, type: 'request' };
};

module.exports = {
  COLLECTION_ROOT_BASENAMES,
  FOLDER_ROOT_BASENAMES,
  BRUNO_CONFIG_BASENAME,
  ENVIRONMENTS_DIR,
  DENY_DIRS,
  hashFile,
  hashFileAsync,
  posixifyPath,
  idForAbsolutePath,
  uidForSeed,
  relativePathWithin,
  resolveDenylist,
  isDenied,
  walk,
  walkAsync,
  defaultClassify
};
