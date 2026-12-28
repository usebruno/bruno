import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { createDatabase } from '../src/node/index';

const KB = 1024;
const MB = 1024 * KB;
const INLINE_MAX_BYTES = MB;
const SEALED_OVERHEAD_BYTES = 52;

const ALL_SIZES: Array<[string, number]> = [
  ['100 B', 100],
  ['1 KB', KB],
  ['10 KB', 10 * KB],
  ['100 KB', 100 * KB],
  ['512 KB', 512 * KB],
  ['900 KB', 900 * KB],
  ['2 MB', 2 * MB],
  ['10 MB', 10 * MB],
  ['50 MB', 50 * MB],
  ['100 MB', 100 * MB],
  ['250 MB', 250 * MB],
  ['500 MB', 500 * MB]
];

type Store = ReturnType<typeof createDatabase> & { dir: string };
type Stats = { median: number; p95: number };
type Result = { label: string; size: number; runs: number; off: { write: Stats; read: Stats }; on: { write: Stats; read: Stats } };

const parseMaxMb = (): number => {
  const arg = process.argv.find((value) => value.startsWith('--max-mb='));
  const maxMb = arg ? Number(arg.split('=')[1]) : 500;
  if (!Number.isFinite(maxMb) || maxMb <= 0) throw new Error('--max-mb must be a positive number');
  return maxMb;
};

const runsFor = (size: number): number => (size <= 100 * KB ? 300 : size <= MB ? 100 : size <= 10 * MB ? 30 : size <= 50 * MB ? 8 : 5);
const warmupsFor = (size: number): number => (size > 50 * MB ? 1 : 5);

const openStores = new Set<Store>();

const removeDir = (dir: string) => {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    console.error(`Could not remove ${dir}, delete it by hand: ${error instanceof Error ? error.message : error}`);
  }
};

const openStore = (encryptionKey?: Uint8Array): Store => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-encryption-bench-'));
  try {
    const opened = createDatabase(path.join(dir, 'bench.db'), {
      pragmas: { journal_mode: 'WAL', synchronous: 'NORMAL' },
      filesDir: path.join(dir, 'files'),
      inlineMaxBytes: INLINE_MAX_BYTES,
      encryptionKey
    });
    if (!opened.db || !opened.files) throw new Error('could not open a benchmark database');
    const store = { ...opened, dir };
    openStores.add(store);
    return store;
  } catch (error) {
    removeDir(dir);
    throw error;
  }
};

const closeStore = (store: Store) => {
  openStores.delete(store);
  try {
    store.db?.close();
  } finally {
    removeDir(store.dir);
  }
};

const closeAllAndExit = (signal: NodeJS.Signals) => {
  process.stderr.write(`\n${signal} received, removing the benchmark databases...\n`);
  [...openStores].forEach(closeStore);
  process.exit(130);
};

process.on('SIGINT', closeAllAndExit);
process.on('SIGTERM', closeAllAndExit);
process.on('SIGHUP', closeAllAndExit);

const elapsedMs = async (task: () => Promise<unknown>): Promise<number> => {
  const start = process.hrtime.bigint();
  await task();
  return Number(process.hrtime.bigint() - start) / 1e6;
};

const toStats = (samples: number[]): Stats => {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.floor(quantile * sorted.length))];
  return { median: at(0.5), p95: at(0.95) };
};

const measure = async (store: Store, payload: Buffer, runs: number) => {
  const files = store.files!;
  for (let i = 0; i < warmupsFor(payload.length); i += 1) {
    const { id } = await files.write(payload);
    await files.read(id);
    await files.remove(id);
  }

  const writes: number[] = [];
  const reads: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    let id = 0;
    writes.push(await elapsedMs(async () => {
      id = (await files.write(payload)).id;
    }));
    reads.push(await elapsedMs(() => files.read(id)));
    await files.remove(id);
  }
  return { write: toStats(writes), read: toStats(reads) };
};

const formatMs = (ms: number): string => (ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : ms < 1000 ? `${ms.toFixed(2)} ms` : `${(ms / 1000).toFixed(2)} s`);
const formatAdded = (on: number, off: number): string => `${on >= off ? '+' : '-'}${formatMs(Math.abs(on - off))}`;
const formatPercent = (on: number, off: number): string => `${on >= off ? '+' : ''}${(((on - off) / off) * 100).toFixed(0)}%`;
const formatGb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

const printTable = (headers: string[], rows: string[][]) => {
  const widths = headers.map((header, column) => Math.max(header.length, ...rows.map((row) => row[column].length)));
  const line = (cells: string[]) => `| ${cells.map((cell, column) => (column < 2 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]))).join(' | ')} |`;
  console.log(line(headers));
  console.log(`|${widths.map((width, column) => (column < 2 ? `:${'-'.repeat(width + 1)}` : `${'-'.repeat(width + 1)}:`)).join('|')}|`);
  rows.forEach((row) => console.log(line(row)));
};

const printEnvironment = (sizes: Array<[string, number]>) => {
  const cpus = os.cpus();
  console.log('## File store encryption benchmark\n');
  console.log(`- OS: ${os.type()} ${os.release()} (${os.platform()} ${os.arch()})`);
  console.log(`- CPU: ${cpus[0]?.model.trim() ?? 'unknown'} × ${cpus.length}`);
  console.log(`- Memory: ${formatGb(os.totalmem())} total, ${formatGb(os.freemem())} free`);
  console.log(`- Node: ${process.version}, OpenSSL ${process.versions.openssl}`);
  console.log(`- Temp folder: ${os.tmpdir()}`);
  console.log(`- Sizes: ${sizes[0][0]} to ${sizes[sizes.length - 1][0]}, inline up to ${INLINE_MAX_BYTES / MB} MB, WAL, synchronous NORMAL\n`);
};

const main = async () => {
  const maxBytes = parseMaxMb() * MB;
  const sizes = ALL_SIZES.filter(([, size]) => size <= maxBytes);
  const largest = sizes[sizes.length - 1][1];
  const neededDisk = largest * 2;
  const freeDisk = fs.statfsSync(os.tmpdir());
  if (freeDisk.bavail * freeDisk.bsize < neededDisk) {
    throw new Error(`needs about ${formatGb(neededDisk)} free in ${os.tmpdir()}; pass --max-mb to test smaller files`);
  }

  printEnvironment(sizes);
  const key = randomBytes(32);
  const results: Result[] = [];

  for (const [label, size] of sizes) {
    const payload = randomBytes(size);
    const runs = runsFor(size);
    process.stderr.write(`Measuring ${label} (${runs} runs)...\n`);

    const plain = openStore();
    let off;
    try {
      off = await measure(plain, payload, runs);
    } finally {
      closeStore(plain);
    }

    const sealed = openStore(key);
    let on;
    try {
      on = await measure(sealed, payload, runs);
    } finally {
      closeStore(sealed);
    }

    results.push({ label, size, runs, off, on });
  }

  console.log('### Median time per file\n');
  printTable(
    ['Size', 'Stored', 'Runs', 'Write off', 'Write on', 'Write added', 'Write %', 'Read off', 'Read on', 'Read added', 'Read %'],
    results.map(({ label, size, runs, off, on }) => [
      label,
      size + SEALED_OVERHEAD_BYTES > INLINE_MAX_BYTES ? 'spilled' : 'inline',
      String(runs),
      formatMs(off.write.median),
      formatMs(on.write.median),
      formatAdded(on.write.median, off.write.median),
      formatPercent(on.write.median, off.write.median),
      formatMs(off.read.median),
      formatMs(on.read.median),
      formatAdded(on.read.median, off.read.median),
      formatPercent(on.read.median, off.read.median)
    ])
  );

  console.log('\n### p95 time per file\n');
  printTable(
    ['Size', 'Stored', 'Write off', 'Write on', 'Read off', 'Read on'],
    results.map(({ label, size, off, on }) => [
      label,
      size + SEALED_OVERHEAD_BYTES > INLINE_MAX_BYTES ? 'spilled' : 'inline',
      formatMs(off.write.p95),
      formatMs(on.write.p95),
      formatMs(off.read.p95),
      formatMs(on.read.p95)
    ])
  );

  const large = results.filter(({ size }) => size >= 2 * MB);
  if (large.length > 0) {
    const perMb = (pick: (result: Result) => number) => large.reduce((sum, result) => sum + pick(result) / (result.size / MB), 0) / large.length;
    const writePerMb = perMb(({ on, off }) => on.write.median - off.write.median);
    const readPerMb = perMb(({ on, off }) => on.read.median - off.read.median);
    console.log(`\nAdded per MB (files of 2 MB and up): write ${formatMs(writePerMb)}, read ${formatMs(readPerMb)}`);
  }
  console.log(`Peak memory of this process: ${formatGb(process.resourceUsage().maxRSS * 1024)}`);
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
