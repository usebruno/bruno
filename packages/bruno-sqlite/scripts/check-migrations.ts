import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findMigrationOrderProblems, type MigrationFile } from './lib/migration-order';

const MIGRATIONS_DIR = 'migrations';

const git = (args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();

const readBaseMigrations = (baseRef: string): MigrationFile[] => {
  const output = git(['ls-tree', baseRef, `${MIGRATIONS_DIR}/`]);
  if (output === '') return [];
  return output
    .split('\n')
    .map((line) => {
      const [meta, filePath] = line.split('\t');
      return { name: path.basename(filePath), blob: meta.split(' ')[2] };
    })
    .filter((file) => file.name.endsWith('.ts'));
};

const readHeadMigrations = (): MigrationFile[] => {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => ({
      name: entry.name,
      blob: git(['hash-object', path.join(MIGRATIONS_DIR, entry.name)])
    }));
};

const main = () => {
  const baseRef = process.env.MIGRATIONS_BASE_REF || 'origin/main';
  const problems = findMigrationOrderProblems(readBaseMigrations(baseRef), readHeadMigrations());

  if (problems.length > 0) {
    console.error(`Migration check against ${baseRef} failed:`);
    problems.forEach((problem) => console.error(`  - ${problem}`));
    process.exitCode = 1;
    return;
  }
  console.log(`Migrations are in order against ${baseRef}.`);
};

main();
