import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { extractFile } from '@electron/asar';

/**
 * Turns `BRUNO_APP` into a Bruno app the suite can launch. Accepted values: docs/playwright-built-app.md.
 * Archives are unpacked into CACHE_DIR and reused by later runs.
 */

const NIGHTLY_REPO = 'usebruno/bruno-nightly-builds';
const NIGHTLY_TAG = /-\d{4}\.\d{2}\.\d{2}$/;
const VERSION = /^v?(\d+\.\d+\.\d+)$/;
const RELEASE_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/tag\/([^/?#]+)$/;

// In the checkout, not the shared temp folder, where another user or CI job could plant a build
const CACHE_DIR = path.join(__dirname, '../../node_modules/.cache/bruno-e2e-builds');
const DELETE_AFTER_UNUSED_MS = 3 * 24 * 60 * 60 * 1000;

// Read once, then removed, so nothing started later (the downloaded build, workers, specs) inherits it
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
delete process.env.GITHUB_TOKEN;
delete process.env.GH_TOKEN;

export type Build = {
  executablePath: string;
  version: string;
  source: string;
};

type Asset = { id: number; name: string; url: string };
type Release = { tag_name: string; assets: Asset[] };

type Platform = {
  assetSuffix: string;
  executable: string;
  unpack: (archive: string, dir: string) => void;
};

const getPlatform = (): Platform => {
  const isArm = process.arch === 'arm64';
  switch (process.platform) {
    case 'win32':
      return {
        assetSuffix: `_${isArm ? 'arm64' : 'x64'}_win.zip`,
        executable: 'Bruno.exe',
        // Windows' own tar: the GNU tar in Git Bash reads "C:" as a remote host
        unpack: (archive, dir) => execFileSync(`${process.env.SystemRoot}\\System32\\tar.exe`, ['-xf', archive, '-C', dir])
      };
    case 'darwin':
      return {
        assetSuffix: `_${isArm ? 'arm64' : 'x64'}_mac.zip`,
        executable: 'Bruno.app/Contents/MacOS/Bruno',
        // ditto keeps the bundle's symlinks and permissions
        unpack: (archive, dir) => execFileSync('ditto', ['-x', '-k', archive, dir])
      };
    default:
      return {
        assetSuffix: `_${isArm ? 'arm64' : 'x86_64'}_linux.AppImage`,
        executable: 'squashfs-root/bruno',
        // Extracting avoids needing FUSE, which CI runners often lack
        unpack: (archive, dir) => {
          fs.chmodSync(archive, 0o755);
          execFileSync(archive, ['--appimage-extract'], { cwd: dir, stdio: 'ignore' });
        }
      };
  }
};

const github = async (url: string, accept = 'application/vnd.github+json') => {
  const response = await fetch(url, {
    headers: { Accept: accept, ...(GITHUB_TOKEN && { Authorization: `Bearer ${GITHUB_TOKEN}` }) }
  });
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}${GITHUB_TOKEN ? '' : ' (private repos and rate limits need GITHUB_TOKEN)'}`);
  }
  return response;
};

const findRelease = async (app: string, assetSuffix: string) => {
  if (app === 'nightly') {
    const response = await github(`https://api.github.com/repos/${NIGHTLY_REPO}/releases`);
    const releases: Release[] = await response.json();
    // Newest first; some nightlies have no build for every OS
    const release = releases.find(({ tag_name, assets }) =>
      NIGHTLY_TAG.test(tag_name) && assets.some(({ name }) => name.endsWith(assetSuffix)));
    if (!release) {
      throw new Error(`No recent nightly has a ${assetSuffix} build`);
    }
    return { repo: NIGHTLY_REPO, release };
  }

  // A version number is short for the URL of that public release
  const url = app.replace(VERSION, 'https://github.com/usebruno/bruno/releases/tag/v$1').match(RELEASE_URL);
  if (!url) {
    return null;
  }
  const [, repo, tag] = url;
  const response = await github(`https://api.github.com/repos/${repo}/releases/tags/${tag}`);
  const release: Release = await response.json();
  return { repo, release };
};

/** Returns the unpacked build called `name`, unpacking it first if no earlier run did. */
const unpackOnce = async (name: string, { executable, unpack }: Platform, getArchive: (dir: string) => Promise<string>) => {
  const buildDir = path.join(CACHE_DIR, name);
  if (!fs.existsSync(buildDir)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const tempDir = fs.mkdtempSync(path.join(CACHE_DIR, 'unpacking-'));
    try {
      const archive = await getArchive(tempDir);
      unpack(archive, tempDir);
      if (path.dirname(archive) === tempDir) {
        fs.rmSync(archive);
      }
      // Renamed into place once complete, so no run ever sees a half-unpacked build
      if (!fs.existsSync(buildDir)) {
        fs.renameSync(tempDir, buildDir);
      }
    } finally {
      // Only still there after a failure, or when another run unpacked the same build first
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
  // Marks the build as used now, for deleteUnusedBuilds
  fs.utimesSync(buildDir, new Date(), new Date());
  return path.join(buildDir, executable);
};

const deleteUnusedBuilds = () => {
  if (!fs.existsSync(CACHE_DIR)) {
    return;
  }
  for (const name of fs.readdirSync(CACHE_DIR)) {
    const dir = path.join(CACHE_DIR, name);
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > DELETE_AFTER_UNUSED_MS) {
        fs.rmSync(dir, { recursive: true });
      }
    } catch {
      // Another run is deleting it, or has it open; a later run tries again
    }
  }
};

const readVersion = (executablePath: string): string => {
  const resources = process.platform === 'darwin' ? '../Resources' : 'resources';
  const asar = path.join(path.dirname(executablePath), resources, 'app.asar');
  return JSON.parse(extractFile(asar, 'package.json').toString()).version;
};

export const getBuild = async (app: string): Promise<Build> => {
  const platform = getPlatform();
  const found = await findRelease(app, platform.assetSuffix);
  let source = 'local build';
  let executablePath = path.resolve(app);

  if (found) {
    source = `${found.repo}@${found.release.tag_name}`;
    const asset = found.release.assets.find(({ name }) => name.endsWith(platform.assetSuffix));
    if (!asset) {
      throw new Error(`${source} has no ${platform.assetSuffix} build`);
    }
    // GitHub gives a re-uploaded file a new id, so a replaced nightly is downloaded again
    executablePath = await unpackOnce(`${asset.id}`, platform, async (dir) => {
      console.log(`[builds] downloading ${asset.name}`);
      const archive = path.join(dir, asset.name);
      const { body } = await github(asset.url, 'application/octet-stream');
      await pipeline(Readable.fromWeb(body as any), fs.createWriteStream(archive));
      return archive;
    });
  } else if (!fs.existsSync(executablePath)) {
    throw new Error(`BRUNO_APP: ${app} is not "nightly", a version like 4.4.0, a GitHub release URL or an existing path`);
  } else if (executablePath.endsWith(path.extname(platform.assetSuffix))) {
    const archive = executablePath;
    const { size, mtimeMs } = fs.statSync(archive);
    executablePath = await unpackOnce(`local-${size}-${mtimeMs}`, platform, async () => archive);
  } else if (executablePath.endsWith('.app')) {
    executablePath = path.join(executablePath, 'Contents/MacOS/Bruno');
  }

  deleteUnusedBuilds();
  return { executablePath, version: readVersion(executablePath), source };
};
