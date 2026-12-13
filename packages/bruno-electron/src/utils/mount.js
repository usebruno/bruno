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

// `**/<name>` with a plain name: path.matchesGlob matches it when the last segment is exactly <name>
// and no folder above it starts with a dot (`**` skips dot folders). Anything else stays a real glob.
const LITERAL_BASENAME_GLOB = /^\*\*\/(?!\.+$)([\w.\- ]+)$/;

// isDenied and matchesPlainPrefix, with the patterns parsed once per walk instead of once per path.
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
  const deniesFile = (relativePathPosix, name, underDotFolder) => {
    if (deniesFolder(relativePathPosix)) return true;
    if (!underDotFolder && basenames.has(name)) return true;
    for (const glob of globs) {
      if (path.matchesGlob(relativePathPosix, glob)) return true;
    }
    return false;
  };
  return { deniesFolder, deniesFile };
};

// Same result and order as walk, without blocking the main process. Directories are read through
// fs.promises, all of a folder's subfolders at once. As in Kitten's reader, only the root and symlinks
// are resolved with realpath: a plain subfolder of a resolved folder is already its own real path.
const walkAsync = async (root, denylist) => {
  const deny = compileDenylist(denylist);
  const visited = new Set();
  const normalizedRoot = path.normalize(root);
  // path.join(root, name), without normalizing every path
  const childOf = (dir, name) => {
    if (dir === '.') return name;
    return dir.endsWith(path.sep) ? dir + name : dir + path.sep + name;
  };

  // what a symlink points at, and its real path when that is a folder; null when the link is broken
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

  const visit = async (absDir, canonicalDir, relDir, relDirPosix, underDotFolder) => {
    if (visited.has(canonicalDir)) return [];
    visited.add(canonicalDir);

    const entries = await fs.promises.readdir(absDir, { withFileTypes: true });

    // files in place, subfolders as promises, so the flattened result keeps walk's order
    const children = [];
    for (const entry of entries) {
      const { name } = entry;
      const childAbs = childOf(absDir, name);
      const childRel = relDir ? relDir + path.sep + name : name;
      const childRelPosix = relDirPosix ? `${relDirPosix}/${name}` : name;

      if (entry.isSymbolicLink()) {
        children.push(followLink(childAbs).then((link) => {
          if (!link) return [];
          if (link.isDirectory) {
            if (!link.canonicalDir || DENY_DIRS.has(name) || deny.deniesFolder(childRelPosix)) return [];
            const underDot = underDotFolder || name.startsWith('.');
            return visit(childAbs, link.canonicalDir, childRel, childRelPosix, underDot);
          }
          if (link.isFile && !deny.deniesFile(childRelPosix, name, underDotFolder)) {
            return [{ relativePath: childRel, absolutePath: childAbs }];
          }
          return [];
        }));
      } else if (entry.isDirectory()) {
        if (DENY_DIRS.has(name) || deny.deniesFolder(childRelPosix)) continue;
        const underDot = underDotFolder || name.startsWith('.');
        children.push(visit(childAbs, childOf(canonicalDir, name), childRel, childRelPosix, underDot));
      } else if (entry.isFile()) {
        if (deny.deniesFile(childRelPosix, name, underDotFolder)) continue;
        children.push({ relativePath: childRel, absolutePath: childAbs });
      }
    }
    return (await Promise.all(children)).flat();
  };

  let canonicalRoot;
  try {
    canonicalRoot = await fs.promises.realpath(normalizedRoot);
  } catch (err) {
    return [];
  }
  return visit(normalizedRoot, canonicalRoot, '', '', false);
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
