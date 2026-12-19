export interface SortableItem {
  name?: string;
  seq?: number;
}

export const sortByNameThenSequence = <T extends SortableItem>(items: T[]): T[] => {
  const isSeqValid = (seq: unknown): boolean =>
    Number.isFinite(seq) && Number.isInteger(seq) && (seq as number) > 0;

  const alphabeticallySorted = [...items].sort((a, b) => (a.name && b.name && a.name.localeCompare(b.name)) || 0);

  const withoutSeq: (T | T[])[] = alphabeticallySorted.filter((f) => !isSeqValid(f.seq));
  const withSeq = alphabeticallySorted
    .filter((f) => isSeqValid(f.seq))
    .sort((a, b) => (a.seq as number) - (b.seq as number));

  const sortedItems = withoutSeq;

  withSeq.forEach((item) => {
    const position = (item.seq as number) - 1;
    const existingItem = withoutSeq[position];

    const hasItemWithSameSeq = Array.isArray(existingItem)
      ? existingItem?.[0]?.seq === item.seq
      : existingItem?.seq === item.seq;

    if (hasItemWithSameSeq) {
      const newGroup = Array.isArray(existingItem) ? [...existingItem, item] : [existingItem, item];
      withoutSeq.splice(position, 1, newGroup);
    } else {
      withoutSeq.splice(position, 0, item);
    }
  });

  return sortedItems.flat() as T[];
};

export const resolveCollectionVersion = (
  brunoConfig: { version?: string; collectionVersion?: string } | null | undefined,
  isOpenCollection: boolean
): string => {
  if (!brunoConfig) return '';
  return (isOpenCollection ? brunoConfig.version : brunoConfig.collectionVersion) || '';
};

// Bound repeated substitutions before a nested folder can double its parent's size again.
const MAX_FOLDER_VARIABLE_LENGTH = 1024 * 1024;

// Resolve only the folder variable's own placeholder before it shadows its parent.
// Other references must still see environment, request and runtime overrides.
export const resolveFolderVariable = (
  name: string,
  value: unknown,
  parentVariables: Record<string, unknown>
): unknown => {
  if (typeof value !== 'string') return value;

  const token = `{{${name}}}`;
  if (!value.includes(token) || !Object.prototype.hasOwnProperty.call(parentVariables, name)) return value;

  const inherited = parentVariables[name];
  if (inherited === undefined) return value;
  if (value === token) return inherited;

  const replacement = typeof inherited === 'object' ? JSON.stringify(inherited) : String(inherited);
  if (replacement.includes(token)) return value;

  const parts = value.split(token);
  const length = value.length + (parts.length - 1) * (replacement.length - token.length);
  return length > MAX_FOLDER_VARIABLE_LENGTH ? value : parts.join(replacement);
};

export default sortByNameThenSequence;
