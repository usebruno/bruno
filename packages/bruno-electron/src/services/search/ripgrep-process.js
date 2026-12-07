const path = require('node:path');
const { spawn } = require('node:child_process');
const { binPathFor } = require('@vscode/ripgrep-universal');
const escapeRegExp = require('lodash/escapeRegExp');
const { defaultClassify, DENY_DIRS, isDenied, posixifyPath, resolveDenylist } = require('../../utils/mount');

// binPathFor ignores the npm_config_arch env override that the package's own rgPath export honours
const RG_PATH = binPathFor({ os: process.platform, arch: process.arch }).replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
const BATCH_SIZE = 200;
const NARROW_LIMIT = 2000;
const HISTORY_SIZE = 10;
// Narrowing reuses an earlier result as the file list for a fast first pass. Results older than
// this are skipped so we go straight to a full-root scan instead of narrow-then-rescan.
const NARROW_MAX_AGE_MS = 2000;
const ARGS_LENGTH_LIMIT = 30000;
const RG_ARGS = [
  '--files-with-matches',
  '--ignore-case',
  '--no-ignore',
  '--hidden',
  '--glob', '*.bru',
  '--glob', '*.yml',
  '--glob', '*.yaml',
  ...[...DENY_DIRS].flatMap((dir) => ['--glob', `!**/${dir}/**`])
];

let current = null;
const history = new Map();

const post = (message) => process.parentPort.postMessage(message);

const isCurrent = (id) => current?.id === id;

const stop = () => {
  if (!current) return;
  current.child?.kill();
  current = null;
};

const chunkPaths = (relativePaths) => {
  const chunks = [];
  let chunk = [];
  let length = 0;
  for (const relativePath of relativePaths) {
    if (chunk.length && length + relativePath.length + 1 > ARGS_LENGTH_LIMIT) {
      chunks.push(chunk);
      chunk = [];
      length = 0;
    }
    chunk.push(relativePath);
    length += relativePath.length + 1;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
};

const patternsKey = (patterns) => (patterns || []).join('\0');

const findNarrowing = (entries, query, key, now = Date.now()) => {
  const needle = query.toLowerCase();
  let best = null;
  for (const entry of entries) {
    if (entry.patternsKey !== key || !needle.includes(entry.query.toLowerCase())) continue;
    if (now - entry.searchedAt > NARROW_MAX_AGE_MS) continue;
    if (!best || entry.paths.length < best.paths.length) best = entry;
  }
  return best;
};

// searchedAt is when the files were last read from a full-root (or sole) disk scan.
const remember = (root, query, paths, key, searchedAt) => {
  if (paths.length > NARROW_LIMIT) return;
  history.set(root, [{ query, paths, patternsKey: key, searchedAt }, ...(history.get(root) || [])].slice(0, HISTORY_SIZE));
};

const isExcluded = (relativePosix, denylist) => relativePosix === 'mocks'
  || relativePosix.startsWith('mocks/')
  || isDenied(relativePosix, denylist);

const NAME_LINE = String.raw`(?m)^[ \t]*name[ \t]*:`;

// A file with no name line is listed under a fallback name, so it is matched on that rather than on
// its content: the directory name for folders, the file name for .bru requests, and the filestore
// parser's placeholder for .yml requests.
const YML_REQUEST_FALLBACK_NAME = 'Untitled Request';

const fallbackNameOf = (relativePath) => {
  if (defaultClassify(relativePath)?.type === 'folder') return path.basename(path.dirname(relativePath));
  return /\.ya?ml$/i.test(relativePath) ? YML_REQUEST_FALLBACK_NAME : path.basename(relativePath);
};

const searchRoot = (id, root, query, targets, narrowed, patterns, { nameless = false, seen = new Set() } = {}) => new Promise((resolve) => {
  const denylist = resolveDenylist(patterns);
  const needle = query.toLowerCase();
  const args = nameless
    ? [...RG_ARGS, '--files-without-match', '--regexp', NAME_LINE]
    : [...RG_ARGS, '--regexp', String.raw`(?m)^[ \t]*(?:name|url)[ \t]*:[^\r\n]*?${escapeRegExp(query)}`];
  const child = spawn(RG_PATH, [...args, '--', ...targets], {
    cwd: narrowed ? root : undefined,
    stdio: ['ignore', 'pipe', 'ignore']
  });
  current.child = child;

  let buffer = '';
  let paths = [];
  const matched = [];

  const flush = () => {
    if (paths.length && isCurrent(id)) post({ type: 'batch', id, root, paths });
    paths = [];
  };

  const collect = (line) => {
    if (!line) return;
    const relativePath = path.relative(root, path.resolve(root, line));
    const type = defaultClassify(relativePath)?.type;
    if ((type !== 'request' && type !== 'folder') || isExcluded(posixifyPath(relativePath), denylist)) return;
    if (nameless && !fallbackNameOf(relativePath).toLowerCase().includes(needle)) return;
    if (seen.has(relativePath)) return;
    seen.add(relativePath);
    paths.push(relativePath);
    if (matched.length <= NARROW_LIMIT) matched.push(relativePath);
    if (paths.length >= BATCH_SIZE) flush();
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    if (!isCurrent(id)) return;
    const lines = (buffer + chunk).split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(collect);
  });

  child.on('error', () => resolve({ matched, failed: true }));

  child.on('close', (code) => {
    if (isCurrent(id)) {
      collect(buffer);
      flush();
    }
    resolve({ matched, failed: code === 2 });
  });
});

const appendMatches = (rootMatches, matched) => {
  if (rootMatches.length <= NARROW_LIMIT) rootMatches.push(...matched);
};

// Named + nameless passes share `seen` so later batches only emit newly discovered paths.
const searchRootPasses = async (id, root, query, targets, narrowed, patterns, seen, rootMatches) => {
  let failed = false;
  for (const nameless of [false, true]) {
    const result = await searchRoot(id, root, query, targets, narrowed, patterns, { nameless, seen });
    if (!isCurrent(id)) return { aborted: true, failed };
    appendMatches(rootMatches, result.matched);
    failed = failed || result.failed;
  }
  return { aborted: false, failed };
};

const searchCollectionRoot = async (id, root, query, patterns, key) => {
  const startedAt = Date.now();
  const prior = findNarrowing(history.get(root) || [], query, key, startedAt);
  const rootMatches = [];
  const seen = new Set();
  let failed = false;

  for (const targets of prior ? chunkPaths(prior.paths) : [[root]]) {
    const pass = await searchRootPasses(id, root, query, targets, Boolean(prior), patterns, seen, rootMatches);
    if (pass.aborted) return { aborted: true };
    failed = failed || pass.failed;
  }

  // Narrowing only sees prior paths, so files created since then are missing until a full
  // rescan. Share `seen` so batches emit only the newly discovered matches.
  if (prior && !failed) {
    const pass = await searchRootPasses(id, root, query, [root], false, patterns, seen, rootMatches);
    if (pass.aborted) return { aborted: true };
    failed = failed || pass.failed;
  }

  if (failed) history.delete(root);
  else remember(root, query, rootMatches, key, startedAt);
  return { aborted: false };
};

const search = async ({ id, roots, query, ignore }) => {
  stop();
  current = { id, child: null };

  for (const root of query ? roots : []) {
    const patterns = ignore?.[root];
    const result = await searchCollectionRoot(id, root, query, patterns, patternsKey(patterns));
    if (result.aborted) return;
  }

  if (isCurrent(id)) {
    current = null;
    post({ type: 'done', id });
  }
};

process.parentPort.on('message', ({ data }) => {
  if (data.type === 'search') void search(data);
  else if (data.type === 'cancel') {
    stop();
    history.clear();
  }
});
