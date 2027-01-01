export type MigrationFile = {
  name: string;
  blob: string;
};

const MIGRATION_FILE_NAME = /^(\d{7})_[a-z0-9_]+\.ts$/;

const sequenceOf = (name: string): number | null => {
  const match = name.match(MIGRATION_FILE_NAME);
  return match ? Number(match[1]) : null;
};

const formatSequence = (sequence: number): string => sequence.toString().padStart(7, '0');

export const findMigrationOrderProblems = (base: MigrationFile[], head: MigrationFile[]): string[] => {
  const problems: string[] = [];
  const headByName = new Map(head.map((file) => [file.name, file]));
  const baseNames = new Set(base.map((file) => file.name));

  for (const file of head) {
    if (sequenceOf(file.name) === null) {
      problems.push(`${file.name}: name must be a 7-digit sequence, an underscore and a lowercase snake_case name, e.g. 0000011_add_table.ts.`);
    }
  }

  const namesBySequence = new Map<number, string[]>();
  for (const file of head) {
    const sequence = sequenceOf(file.name);
    if (sequence === null) continue;
    namesBySequence.set(sequence, [...(namesBySequence.get(sequence) ?? []), file.name]);
  }
  for (const [sequence, names] of namesBySequence) {
    if (names.length > 1) {
      problems.push(`sequence ${formatSequence(sequence)} is used by more than one migration: ${names.join(', ')}.`);
    }
  }

  for (const file of base) {
    const current = headByName.get(file.name);
    if (current === undefined) {
      problems.push(`${file.name}: already merged migrations must not be deleted or renamed.`);
    } else if (current.blob !== file.blob) {
      problems.push(`${file.name}: already merged migrations must not be modified; add a new migration instead.`);
    }
  }

  const baseMax = Math.max(0, ...base.map((file) => sequenceOf(file.name) ?? 0));
  const added = head
    .filter((file) => !baseNames.has(file.name))
    .map((file) => ({ name: file.name, sequence: sequenceOf(file.name) }))
    .filter((file): file is { name: string; sequence: number } => file.sequence !== null)
    .sort((a, b) => a.sequence - b.sequence);

  added.forEach((file, index) => {
    const expected = baseMax + index + 1;
    if (file.sequence !== expected) {
      problems.push(
        `${file.name}: new migrations must continue the sequence without gaps; expected ${formatSequence(expected)}. Rename it, or rebase if the base branch gained migrations.`
      );
    }
  });

  return problems;
};
