const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  withFileLock,
  removeGitMetadata,
  safeWriteFile,
  safeWriteFileSync,
  isEnvironmentFile
} = require('../../src/utils/filesystem');

// Manual-gate helper: returns a Promise + a `resolve` function. Tests use this
// to deterministically interleave two async operations through withFileLock —
// without it, racing setTimeouts make the test flaky.
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// Drain the entire microtask queue. withFileLock chains `.catch().then(() => fn())`,
// so fn() starts two microtask hops after the synchronous call — a single
// `await Promise.resolve()` isn't enough. setImmediate runs after all queued
// microtasks resolve, giving us a clean barrier.
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('withFileLock', () => {
  test('serializes two concurrent ops on the same path in queued order', async () => {
    const events = [];
    const gateA = deferred();
    const gateB = deferred();

    const opA = withFileLock('/p/one', async () => {
      events.push('A:start');
      await gateA.promise;
      events.push('A:end');
      return 'A';
    });

    // Start B while A is still inside its critical section. B must NOT start
    // until A resolves — that's the whole point of the lock.
    const opB = withFileLock('/p/one', async () => {
      events.push('B:start');
      await gateB.promise;
      events.push('B:end');
      return 'B';
    });

    // Let microtasks settle. A should have started but B must still be queued.
    await flush();
    expect(events).toEqual(['A:start']);

    // Open A's gate first; B's start should follow.
    gateA.resolve();
    await flush();
    expect(events).toEqual(['A:start', 'A:end', 'B:start']);

    gateB.resolve();

    const [a, b] = await Promise.all([opA, opB]);
    expect(a).toBe('A');
    expect(b).toBe('B');
    expect(events).toEqual(['A:start', 'A:end', 'B:start', 'B:end']);
  });

  test('different paths run concurrently (lock is per-path)', async () => {
    const events = [];
    const gateA = deferred();
    const gateB = deferred();

    const opA = withFileLock('/p/one', async () => {
      events.push('A:start');
      await gateA.promise;
      events.push('A:end');
    });

    const opB = withFileLock('/p/two', async () => {
      events.push('B:start');
      await gateB.promise;
      events.push('B:end');
    });

    // Both should be inside their critical sections concurrently.
    await flush();
    expect(events.sort()).toEqual(['A:start', 'B:start']);

    // Resolve in reverse order to demonstrate true independence — B finishes
    // before A despite starting in a separate concurrent path.
    gateB.resolve();
    await opB;
    expect(events).toContain('B:end');
    expect(events).not.toContain('A:end');

    gateA.resolve();
    await opA;
    expect(events).toContain('A:end');
  });

  test('an error in op A does NOT block op B on the same path', async () => {
    // Pre-fix: if `prior` rejected, `prior.then(...)` would also reject, leaking
    // an unhandled rejection AND propagating B's chain to a rejected state before
    // its own fn ran. The `.catch(() => {})` on `prior` is what makes B independent.
    const opA = withFileLock('/p/lock-err', async () => {
      throw new Error('boom');
    });

    const opB = withFileLock('/p/lock-err', async () => {
      return 'B-completed';
    });

    await expect(opA).rejects.toThrow('boom');
    await expect(opB).resolves.toBe('B-completed');
  });

  test('subsequent ops on a path after the queue drains start a fresh chain', async () => {
    // Regression guard: the cleanup `if (_pathLocks.get(pathname) === next) delete`
    // must remove the entry when the queue drains, so a later op on the same path
    // doesn't chain off a stale (already-settled) promise. If it did, the new op
    // would still run — but the lock would leak one Map entry per saved file.
    const order = [];

    await withFileLock('/p/drained', async () => {
      order.push('first');
    });
    await withFileLock('/p/drained', async () => {
      order.push('second');
    });

    expect(order).toEqual(['first', 'second']);
  });

  test('three concurrent ops on the same path execute strictly in queued order', async () => {
    // Smoke test for the rapid-fire scripted-write scenario: a folder run
    // emitting bru.setEnvVar(..., persist:true) on each of 3 back-to-back requests.
    const events = [];
    const gates = [deferred(), deferred(), deferred()];

    const ops = gates.map((g, i) =>
      withFileLock('/p/triple', async () => {
        events.push(`op-${i}:start`);
        await g.promise;
        events.push(`op-${i}:end`);
      })
    );

    await flush();
    expect(events).toEqual(['op-0:start']);

    gates[0].resolve();
    await flush();
    expect(events).toEqual(['op-0:start', 'op-0:end', 'op-1:start']);

    gates[1].resolve();
    await flush();
    expect(events).toEqual(['op-0:start', 'op-0:end', 'op-1:start', 'op-1:end', 'op-2:start']);

    gates[2].resolve();
    await Promise.all(ops);
    expect(events).toEqual([
      'op-0:start', 'op-0:end',
      'op-1:start', 'op-1:end',
      'op-2:start', 'op-2:end'
    ]);
  });

  test('the inner fn sees post-prior-write state (read-modify-write safety)', async () => {
    // The reason the lock exists. Simulate the env-save read-then-write pattern:
    // two writers both read the "file," compute new content, then write. Without
    // the lock the second writer's read would capture pre-first-write state and
    // overwrite the first writer's update.
    let onDisk = '0';

    const write = (newContent) =>
      withFileLock('/p/rmw', async () => {
        const existing = onDisk; // "read"
        const merged = `${existing}+${newContent}`;
        // Simulate a small async cost between read and write.
        await new Promise((r) => setImmediate(r));
        onDisk = merged; // "write"
      });

    // Fire both concurrently; without the lock the second read would see '0'
    // and overwrite '0+A' with '0+B'. With the lock the second read sees '0+A'.
    await Promise.all([write('A'), write('B')]);

    expect(onDisk).toBe('0+A+B');
  });
});

describe('removeGitMetadata', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-git-metadata-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('removes .git folders and files in any case at any depth and keeps everything else', async () => {
    fs.mkdirSync(path.join(tempDir, '.git', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.git', 'hooks', 'post-checkout'), '#!/bin/sh');
    fs.mkdirSync(path.join(tempDir, 'users'));
    fs.writeFileSync(path.join(tempDir, 'users', '.git'), 'gitdir: ../repo');
    fs.mkdirSync(path.join(tempDir, 'orders', '.GIT'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'opencollection.yml'), '');
    fs.writeFileSync(path.join(tempDir, '.gitignore'), '');

    await removeGitMetadata(tempDir);

    expect(fs.existsSync(path.join(tempDir, '.git'))).toBe(false);
    expect(fs.existsSync(path.join(tempDir, 'users', '.git'))).toBe(false);
    expect(fs.existsSync(path.join(tempDir, 'orders', '.GIT'))).toBe(false);
    expect(fs.existsSync(path.join(tempDir, 'opencollection.yml'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, '.gitignore'))).toBe(true);
  });

  test('removes a .git symlink without deleting the folder it points to', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-git-metadata-outside-'));
    try {
      fs.writeFileSync(path.join(outside, 'config'), '[core]');
      fs.symlinkSync(outside, path.join(tempDir, '.git'), 'junction');

      await removeGitMetadata(tempDir);

      expect(fs.existsSync(path.join(tempDir, '.git'))).toBe(false);
      expect(fs.existsSync(path.join(outside, 'config'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  test('does not follow a symlink into a folder outside the tree', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-git-metadata-outside-'));
    try {
      fs.mkdirSync(path.join(outside, '.git'));
      fs.writeFileSync(path.join(outside, '.git', 'config'), '[core]');
      fs.symlinkSync(outside, path.join(tempDir, 'linked-folder'), 'junction');

      await removeGitMetadata(tempDir);

      expect(fs.existsSync(path.join(tempDir, 'linked-folder'))).toBe(true);
      expect(fs.existsSync(path.join(outside, '.git', 'config'))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('isEnvironmentFile', () => {
  test('matches .bru and .yml files directly inside an environments directory', () => {
    expect(isEnvironmentFile(path.join('collection', 'environments', 'prod.bru'))).toBe(true);
    expect(isEnvironmentFile(path.join('collection', 'environments', 'prod.yml'))).toBe(true);
  });

  test('does not match request files, nested files or other extensions', () => {
    expect(isEnvironmentFile(path.join('collection', 'get-user.bru'))).toBe(false);
    expect(isEnvironmentFile(path.join('collection', 'environments', 'nested', 'prod.bru'))).toBe(false);
    expect(isEnvironmentFile(path.join('collection', 'environments', 'notes.txt'))).toBe(false);
    expect(isEnvironmentFile('')).toBe(false);
    expect(isEnvironmentFile(null)).toBe(false);
  });
});

// POSIX permission modes do not apply on Windows.
const describePosixOnly = process.platform === 'win32' ? describe.skip : describe;

describePosixOnly('environment file permissions (issue #2016)', () => {
  let tempDir;
  let envDir;

  const modeOf = (filePath) => fs.statSync(filePath).mode & 0o777;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-env-permissions-'));
    envDir = path.join(tempDir, 'environments');
    fs.mkdirSync(envDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('safeWriteFileSync creates an environment file with 0600 permissions', () => {
    const envFile = path.join(envDir, 'prod.bru');
    safeWriteFileSync(envFile, 'vars {}');
    expect(modeOf(envFile)).toBe(0o600);
  });

  test('safeWriteFile creates an environment file with 0600 permissions', async () => {
    const envFile = path.join(envDir, 'prod.yml');
    await safeWriteFile(envFile, 'variables: []');
    expect(modeOf(envFile)).toBe(0o600);
  });

  test('rewriting a pre-existing environment file tightens its permissions to 0600', () => {
    const envFile = path.join(envDir, 'prod.bru');
    fs.writeFileSync(envFile, 'vars {}');
    fs.chmodSync(envFile, 0o644);
    expect(modeOf(envFile)).toBe(0o644);

    safeWriteFileSync(envFile, 'vars { updated: true }');
    expect(modeOf(envFile)).toBe(0o600);
  });

  test('safeWriteFileSync creates a new environment file 0600 under umask 022 even if chmod never runs', () => {
    // Regression test for the CodeRabbit finding: with umask 022 the file is
    // created 0644 and only the chmod afterwards tightens it, so stubbing the
    // chmod out must still leave 0600 — that is only possible when the mode is
    // passed at creation time. Without the creation mode this test sees 0644.
    // Note: filesystem.js uses fs-extra, not node:fs, so the stub targets
    // fs-extra's chmodSync — stubbing node:fs would leave the real chmod in
    // place and the test would pass for the wrong reason.
    const fsExtra = require('fs-extra');
    const chmodSpy = jest.spyOn(fsExtra, 'chmodSync').mockImplementation(() => {});
    const previousUmask = process.umask(0o022);
    try {
      const envFile = path.join(envDir, 'prod.bru');
      safeWriteFileSync(envFile, 'vars {}');
      expect(modeOf(envFile)).toBe(0o600);
    } finally {
      process.umask(previousUmask);
      chmodSpy.mockRestore();
    }
  });

  test('safeWriteFile creates a new environment file 0600 under umask 022 even if chmod never runs', async () => {
    const fsExtra = require('fs-extra');
    const chmodSpy = jest.spyOn(fsExtra, 'chmodSync').mockImplementation(() => {});
    const previousUmask = process.umask(0o022);
    try {
      const envFile = path.join(envDir, 'prod.yml');
      await safeWriteFile(envFile, 'variables: []');
      expect(modeOf(envFile)).toBe(0o600);
    } finally {
      process.umask(previousUmask);
      chmodSpy.mockRestore();
    }
  });

  test('files outside an environments directory keep their permissions', () => {
    const requestFile = path.join(tempDir, 'get-user.bru');
    fs.writeFileSync(requestFile, 'meta {}');
    fs.chmodSync(requestFile, 0o644);

    safeWriteFileSync(requestFile, 'meta { updated: true }');
    expect(modeOf(requestFile)).toBe(0o644);
  });
});
