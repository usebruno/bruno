import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

/**
 * Resolves `BRUNO_APP` to a Bruno desktop build the e2e suite can launch instead of the source checkout.
 * Accepted values: docs/playwright-testing-guide.md, "Running Against a Built App".
 *
 * Builds are unpacked into <os temp>/bruno-e2e/builds (BRUNO_APP_CACHE_DIR overrides it), one folder per
 * channel (the release repo, or "local" for zips and AppImages on disk), and reused while their content is
 * unchanged. Each fetch keeps the KEEP_PER_CHANNEL most recently used builds of every channel and deletes the
 * rest, and any build unused for UNUSED_BUILD_DAYS.
 */

const STABLE_REPO = 'usebruno/bruno';
const NIGHTLY_REPO = 'usebruno/bruno-nightly-builds';

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };

// An unpacked build is ~600 MB. Two per channel covers comparing today's nightly with yesterday's,
// or one release with the previous one.
const KEEP_PER_CHANNEL = 2;
const UNUSED_BUILD_DAYS = 7;
// A staging folder or download this old belongs to a run that died, not one still in progress
const ABANDONED_STAGING_MS = 60 * 60 * 1000;
const LAST_USED_FILE = '.last-used';
const LOCAL_CHANNEL = 'local';

export type FetchedBuild = {
  executablePath: string;
  // What the app itself reports (`app.getVersion()`); a nightly carries its base version and the date only in its tag
  version: string | null;
  repo: string | null;
  tag: string | null;
};

type ReleaseRequest = {
  repo: string;
  tag: string | null;
  // Without a tag: take the newest release that has a build for this platform, instead of the latest release
  newestWithBuild?: boolean;
};

// `digest` ("sha256:<hex>") is present on files uploaded since GitHub started recording it in 2025
type GithubAsset = { id: number; name: string; url: string; size: number; digest?: string | null };
type GithubRelease = { tag_name: string; assets: GithubAsset[] };

type PlatformBuild = {
  assetPattern: RegExp;
  // Relative to the extracted build
  entry: string;
  extract: (archivePath: string, destDir: string) => void;
};

export const isSourceApp = (spec: string | undefined) => !spec || spec.trim() === '' || spec.trim() === 'source';

const githubToken = () => process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

const githubHeaders = (accept: string): Record<string, string> => {
  const token = githubToken();
  return {
    'Accept': accept,
    'User-Agent': 'bruno-e2e',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
};

const githubApi = async <T>(apiPath: string): Promise<T> => {
  const response = await fetch(`https://api.github.com${apiPath}`, { headers: githubHeaders('application/vnd.github+json') });
  if (!response.ok) {
    const hint = response.status === 404
      ? ` (no such release${githubToken() ? '' : ', or the repository is private and needs GITHUB_TOKEN'})`
      : response.status === 403 && !githubToken()
        ? ' (anonymous GitHub API rate limit; set GITHUB_TOKEN)'
        : '';
    throw new Error(`GitHub API ${apiPath} returned ${response.status}${hint}`);
  }
  return response.json() as Promise<T>;
};

const parseAppSpec = (spec: string): ReleaseRequest | { localPath: string } => {
  const value = spec.trim();

  const releaseUrl = value.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/tag\/([^/?#]+)$/);
  if (releaseUrl) return { repo: releaseUrl[1], tag: decodeURIComponent(releaseUrl[2]) };

  if (value === 'latest') return { repo: STABLE_REPO, tag: null };
  // Some nightlies ship only a few platforms (a skipped scheduled run, a manual Linux-only upload)
  if (value === 'nightly') return { repo: NIGHTLY_REPO, tag: null, newestWithBuild: true };

  if (/^v?\d+\.\d+\.\d+-\d{4}\.\d{2}\.\d{2}$/.test(value)) {
    return { repo: NIGHTLY_REPO, tag: value.startsWith('v') ? value : `v${value}` };
  }
  if (/^v?\d+\.\d+\.\d+(-[\w.]+)?$/.test(value)) {
    return { repo: STABLE_REPO, tag: value.startsWith('v') ? value : `v${value}` };
  }

  return { localPath: path.resolve(value) };
};

const findRelease = async ({ repo, tag, newestWithBuild }: ReleaseRequest, assetPattern: RegExp): Promise<GithubRelease> => {
  if (tag) return githubApi<GithubRelease>(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
  if (!newestWithBuild) return githubApi<GithubRelease>(`/repos/${repo}/releases/latest`);

  // Newest first, as GitHub lists them
  const releases = (await githubApi<(GithubRelease & { draft: boolean })[]>(`/repos/${repo}/releases?per_page=100`))
    .filter((release) => !release.draft);
  const index = releases.findIndex((release) => release.assets.some((asset) => assetPattern.test(asset.name)));
  if (index < 0) throw new Error(`None of the latest 100 releases in ${repo} has a build for ${process.platform}-${process.arch}`);
  if (index > 0) {
    const skipped = releases.slice(0, index).map((release) => release.tag_name).join(', ');
    console.log(`[builds] skipped ${skipped}: no build for ${process.platform}-${process.arch}`);
  }
  return releases[index];
};

const platformBuild = (): PlatformBuild => {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  switch (process.platform) {
    case 'win32':
      return {
        assetPattern: new RegExp(`^bruno_.+_${arch}_win\\.zip$`),
        entry: 'Bruno.exe',
        // Windows' own bsdtar: a GNU tar earlier on PATH (Git Bash) reads "C:" as a remote host
        extract: (archive, dest) =>
          execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', dest])
      };
    case 'darwin':
      return {
        assetPattern: new RegExp(`^bruno_.+_${arch}_mac\\.zip$`),
        entry: path.join('Bruno.app', 'Contents', 'MacOS', 'Bruno'),
        // ditto keeps the bundle's symlinks and permissions, which a plain unzip can lose
        extract: (archive, dest) => execFileSync('ditto', ['-x', '-k', archive, dest])
      };
    case 'linux':
      return {
        assetPattern: new RegExp(`^bruno_.+_${arch === 'x64' ? 'x86_64' : 'arm64'}_linux\\.AppImage$`),
        entry: path.join('squashfs-root', 'bruno'),
        // Extracting avoids needing FUSE to mount the AppImage, which CI runners often lack
        extract: (archive, dest) => {
          fs.chmodSync(archive, 0o755);
          execFileSync(archive, ['--appimage-extract'], { cwd: dest, stdio: 'ignore' });
        }
      };
    default:
      throw new Error(`No Bruno desktop build for ${process.platform}`);
  }
};

const cacheRoot = () =>
  process.env.BRUNO_APP_CACHE_DIR
    ? path.resolve(process.env.BRUNO_APP_CACHE_DIR)
    : path.join(os.tmpdir(), 'bruno-e2e', 'builds');

const sha256OfFile = async (file: string) => {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
};

/** Downloads to `destFile`, checked against GitHub's sha256 when the asset has one. */
const downloadAsset = async (asset: GithubAsset, destFile: string) => {
  const expectedSha256 = asset.digest?.startsWith('sha256:') ? asset.digest.slice('sha256:'.length) : null;
  // Per process, so two runs fetching the same build never write into one file
  const partial = `${destFile}.${process.pid}.partial`;
  try {
    console.log(`[builds] downloading ${asset.name} (${Math.round(asset.size / 1e6)} MB)`);
    // The asset API URL serves public and private releases alike; GitHub redirects it to the file
    const response = await fetch(asset.url, { headers: githubHeaders('application/octet-stream') });
    if (!response.ok || !response.body) throw new Error(`download of ${asset.name} returned ${response.status}`);
    await pipeline(Readable.fromWeb(response.body as any), fs.createWriteStream(partial));
    if (expectedSha256) {
      const actualSha256 = await sha256OfFile(partial);
      if (actualSha256 !== expectedSha256) {
        throw new Error(`${asset.name} sha256 is ${actualSha256}, GitHub lists ${expectedSha256}`);
      }
    }
    fs.renameSync(partial, destFile);
  } finally {
    // A half-written or corrupt archive must never be mistaken for a finished one
    fs.rmSync(partial, REMOVE_OPTIONS);
  }
};

const markUsed = (buildDir: string) => fs.writeFileSync(path.join(buildDir, LAST_USED_FILE), new Date().toISOString());

/** Extracts into a staging folder and renames it into place, so an interrupted run leaves no half build. */
const extractInto = (build: PlatformBuild, archive: string, destDir: string) => {
  const staging = `${destDir}.${process.pid}.partial`;
  fs.rmSync(staging, REMOVE_OPTIONS);
  fs.mkdirSync(staging, { recursive: true });
  try {
    build.extract(archive, staging);
    if (!fs.existsSync(path.join(staging, build.entry))) {
      throw new Error(`${path.basename(archive)} has no ${build.entry} after extracting`);
    }
    // Another run may have finished the same build meanwhile; its copy is identical, so keep that one
    if (!fs.existsSync(path.join(destDir, build.entry))) {
      fs.rmSync(destDir, REMOVE_OPTIONS);
      fs.renameSync(staging, destDir);
    }
  } finally {
    fs.rmSync(staging, REMOVE_OPTIONS);
  }
};

/**
 * Reads `version` from the build's `app.asar` package.json, which is what `app.getVersion()` reports.
 * An asar starts with a pickled JSON header: [4][header pickle size][payload size][header length][header JSON];
 * file offsets in the header count from the end of the header pickle.
 */
const readAppVersion = (executablePath: string): string | null => {
  const resources = process.platform === 'darwin'
    ? path.join(path.dirname(executablePath), '..', 'Resources')
    : path.join(path.dirname(executablePath), 'resources');
  const asarPath = path.join(resources, 'app.asar');
  let fd: number | undefined;
  try {
    fd = fs.openSync(asarPath, 'r');
    const sizes = Buffer.alloc(16);
    fs.readSync(fd, sizes, 0, 16, 0);
    const headerPickleSize = sizes.readUInt32LE(4);
    const headerLength = sizes.readUInt32LE(12);
    const header = Buffer.alloc(headerLength);
    fs.readSync(fd, header, 0, headerLength, 16);
    const entry = JSON.parse(header.toString('utf-8')).files['package.json'];
    const pkg = Buffer.alloc(entry.size);
    fs.readSync(fd, pkg, 0, entry.size, 8 + headerPickleSize + Number(entry.offset));
    return JSON.parse(pkg.toString('utf-8')).version ?? null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

const channelDir = (cacheDir: string, channel: string) => path.join(cacheDir, channel.replace('/', '__'));

const resolveRelease = async (request: ReleaseRequest, cacheDir: string): Promise<FetchedBuild> => {
  const build = platformBuild();
  const release = await findRelease(request, build.assetPattern);
  const asset = release.assets.find((candidate) => build.assetPattern.test(candidate.name));
  if (!asset) {
    throw new Error(
      `${request.repo}@${release.tag_name} has no build for ${process.platform}-${process.arch} (looked for ${build.assetPattern}); `
      + `available: ${release.assets.map((a) => a.name).join(', ')}`
    );
  }

  // Keyed by content: the same file is reused under any tag, and a file re-uploaded under the same tag
  // (nightly jobs upload with --clobber) is fetched again. Files without a recorded digest fall back to
  // the asset id, which GitHub changes on every upload.
  const contentKey = asset.digest?.startsWith('sha256:') ? asset.digest.slice('sha256:'.length, 'sha256:'.length + 16) : `asset-${asset.id}`;
  const destDir = path.join(channelDir(cacheDir, request.repo), `${process.platform}-${process.arch}-${contentKey}`);
  const executablePath = path.join(destDir, build.entry);

  if (!fs.existsSync(executablePath)) {
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    const archive = `${destDir}.${asset.name.split('.').pop()}`;
    try {
      await downloadAsset(asset, archive);
      extractInto(build, archive, destDir);
    } finally {
      fs.rmSync(archive, REMOVE_OPTIONS);
    }
  }

  markUsed(destDir);
  return { executablePath, version: readAppVersion(executablePath), repo: request.repo, tag: release.tag_name };
};

const resolveLocal = (localPath: string, cacheDir: string): FetchedBuild => {
  if (!fs.existsSync(localPath)) {
    throw new Error(`BRUNO_APP: ${localPath} does not exist and is not a known release name (latest, nightly, 4.4.0, ...)`);
  }

  const fromLocal = (executablePath: string): FetchedBuild => ({
    executablePath,
    version: readAppVersion(executablePath),
    repo: null,
    tag: null
  });

  if (localPath.endsWith('.app') && fs.statSync(localPath).isDirectory()) {
    return fromLocal(path.join(localPath, 'Contents', 'MacOS', 'Bruno'));
  }

  if (/\.(zip|AppImage)$/i.test(localPath)) {
    const build = platformBuild();
    // Path, size and mtime stand in for content: hashing a 200 MB archive on every run would cost more than it saves
    const stat = fs.statSync(localPath);
    const key = createHash('sha1').update(`${localPath}|${stat.size}|${stat.mtimeMs}`).digest('hex').slice(0, 12);
    const destDir = path.join(channelDir(cacheDir, LOCAL_CHANNEL), `${path.basename(localPath)}-${key}`);
    if (!fs.existsSync(path.join(destDir, build.entry))) extractInto(build, localPath, destDir);
    markUsed(destDir);
    return fromLocal(path.join(destDir, build.entry));
  }

  return fromLocal(localPath);
};

const removeQuietly = (target: string, reason: string) => {
  try {
    fs.rmSync(target, REMOVE_OPTIONS);
    console.log(`[builds] removed ${target} (${reason})`);
  } catch {
    // Still open in another run; the next fetch tries again
  }
};

/**
 * Per channel, keeps the KEEP_PER_CHANNEL most recently used builds and deletes the others, plus any build
 * unused for UNUSED_BUILD_DAYS and staging left behind by a run that died.
 */
const pruneBuilds = (cacheDir: string) => {
  const unusedCutoff = Date.now() - UNUSED_BUILD_DAYS * 24 * 60 * 60 * 1000;
  const abandonedCutoff = Date.now() - ABANDONED_STAGING_MS;

  let channels: string[];
  try {
    channels = fs.readdirSync(cacheDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return;
  }

  for (const channel of channels) {
    const dir = path.join(cacheDir, channel);
    const builds: { path: string; lastUsed: number }[] = [];

    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      const marker = path.join(entryPath, LAST_USED_FILE);
      if (entry.isDirectory() && fs.existsSync(marker)) {
        builds.push({ path: entryPath, lastUsed: fs.statSync(marker).mtimeMs });
      } else if (fs.statSync(entryPath).mtimeMs < abandonedCutoff) {
        removeQuietly(entryPath, 'left by an interrupted run');
      }
    }

    builds
      .sort((a, b) => b.lastUsed - a.lastUsed)
      .forEach((build, index) => {
        if (index >= KEEP_PER_CHANNEL) removeQuietly(build.path, `older than the ${KEEP_PER_CHANNEL} most recently used in ${channel}`);
        else if (build.lastUsed < unusedCutoff) removeQuietly(build.path, `unused for ${UNUSED_BUILD_DAYS} days`);
      });
  }
};

export const fetchBuild = async (spec: string): Promise<FetchedBuild> => {
  const dir = cacheRoot();
  const parsed = parseAppSpec(spec);
  const app = 'localPath' in parsed ? resolveLocal(parsed.localPath, dir) : await resolveRelease(parsed, dir);
  // After the build in hand is marked used, so it is always among the kept ones
  pruneBuilds(dir);
  return app;
};
