import { findMigrationOrderProblems, type MigrationFile } from '../../scripts/lib/migration-order';

const file = (name: string, blob = `blob-${name}`): MigrationFile => ({ name, blob });

const merged = [file('0000001_one.ts'), file('0000002_two.ts'), file('0000004_four.ts')];

describe('findMigrationOrderProblems', () => {
  it('accepts unchanged migrations, including a gap that is already merged', () => {
    expect(findMigrationOrderProblems(merged, merged)).toEqual([]);
  });

  it('accepts new migrations that continue the sequence', () => {
    const head = [...merged, file('0000005_five.ts'), file('0000006_six.ts')];

    expect(findMigrationOrderProblems(merged, head)).toEqual([]);
  });

  it('rejects a new migration that fills a merged gap', () => {
    const head = [...merged, file('0000003_three.ts')];

    expect(findMigrationOrderProblems(merged, head)).toEqual([
      expect.stringMatching(/^0000003_three\.ts: .*expected 0000005/)
    ]);
  });

  it('rejects a new migration that skips a number', () => {
    const head = [...merged, file('0000006_six.ts')];

    expect(findMigrationOrderProblems(merged, head)).toEqual([
      expect.stringMatching(/^0000006_six\.ts: .*expected 0000005/)
    ]);
  });

  it('rejects two migrations sharing a sequence', () => {
    const head = [...merged, file('0000005_five.ts'), file('0000005_also_five.ts')];

    expect(findMigrationOrderProblems(merged, head)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^sequence 0000005 is used by more than one migration/)])
    );
  });

  it('rejects editing a merged migration', () => {
    const head = [merged[0], file('0000002_two.ts', 'edited'), merged[2]];

    expect(findMigrationOrderProblems(merged, head)).toEqual([
      expect.stringMatching(/^0000002_two\.ts: already merged migrations must not be modified/)
    ]);
  });

  it('rejects deleting or renaming a merged migration', () => {
    const head = [merged[0], file('0000002_renamed.ts', merged[1].blob), merged[2]];

    expect(findMigrationOrderProblems(merged, head)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^0000002_two\.ts: already merged migrations must not be deleted or renamed/)])
    );
  });

  it('rejects a file name without a 7-digit sequence', () => {
    const head = [...merged, file('5_five.ts')];

    expect(findMigrationOrderProblems(merged, head)).toEqual([
      expect.stringMatching(/^5_five\.ts: name must be a 7-digit sequence/)
    ]);
  });

  it('starts the sequence at 0000001 when the base has no migrations', () => {
    expect(findMigrationOrderProblems([], [file('0000001_one.ts')])).toEqual([]);
    expect(findMigrationOrderProblems([], [file('0000002_two.ts')])).toEqual([
      expect.stringMatching(/expected 0000001/)
    ]);
  });
});
