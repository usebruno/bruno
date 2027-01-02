import { DotenvVariable, jsonToDotenv, serializeDotenvValue } from './jsonToDotenv';

// Matches the same entries as dotenv's own regex. We need our own copy because dotenv.parse only returns
// values, and patching a file in place also needs the position of each value.
const LEADING_SPACE = String.raw`(?<leadingSpace>\s*)`;
const EXPORT_PREFIX = String.raw`(?<exportPrefix>(?:export\s+)?)`;
const NAME = String.raw`(?<name>[\w.-]+)`;
// `=` allows spaces on both sides; `:` needs a space after it (`KEY: v`, not `KEY:v` or `KEY :v`).
// `\s` also matches `\n`, so `KEY:\nOTHER=1` parses as KEY="OTHER=1", same as dotenv.
const SEPARATOR = String.raw`(?<separator>\s*=\s*?|:\s+?)`;
const quoted = (q: string) => String.raw`\s*${q}(?:\\${q}|[^${q}])*${q}`;
const UNQUOTED = String.raw`[^#\r\n]+`;
const VALUE = `(?<rawValue>${[quoted('\''), quoted('"'), quoted('`'), UNQUOTED].join('|')})?`;
const TRAILING = String.raw`\s*(?:#.*)?`;

const DOTENV_ENTRY_REGEX = new RegExp(
  `^${LEADING_SPACE}${EXPORT_PREFIX}${NAME}${SEPARATOR}${VALUE}${TRAILING}$`,
  'mg'
);

const QUOTES = ['\'', '"', '`'];

interface DotenvEntry {
  name: string;
  lineStart: number;
  valueStart: number;
  valueEnd: number;
  rawValue: string;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
}

// Same value rules as dotenv: trim, strip the outer quotes, expand \n and \r only inside double quotes.
const parseDotenvValue = (rawValue: string): string => {
  const value = rawValue.trim();
  const unquoted = value.replace(/^(['"`])([\s\S]*)\1$/mg, '$2');
  if (value[0] === '"') {
    return unquoted.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
  }
  return unquoted;
};

const findEntries = (content: string): DotenvEntry[] => {
  const entries: DotenvEntry[] = [];
  const regex = new RegExp(DOTENV_ENTRY_REGEX.source, DOTENV_ENTRY_REGEX.flags);
  let match;

  while ((match = regex.exec(content)) !== null) {
    const { leadingSpace, exportPrefix, name, separator, rawValue = '' } = match.groups!;
    // The leading `\s*` can also match blank lines above the entry. Start at the entry's own line, so that
    // deleting the entry keeps those blank lines.
    const lineStart = match.index + leadingSpace.lastIndexOf('\n') + 1;
    const rawValueStart = match.index + leadingSpace.length + exportPrefix.length + name.length + separator.length;
    const leadingValueSpace = rawValue.length - rawValue.trimStart().length;
    const valueStart = rawValueStart + leadingValueSpace;

    entries.push({
      name,
      lineStart,
      valueStart,
      valueEnd: valueStart + rawValue.trim().length,
      rawValue
    });
  }

  return entries;
};

// Writes the new value with the quotes the old value had, so an edit does not change the quote style.
// Returns null when dotenv would read the value back differently in that style. The caller then picks another style.
const serializeInOriginalStyle = (value: string, originalValue: string): string | null => {
  const quote = originalValue[0];
  const isQuoted = QUOTES.includes(quote) && originalValue.length >= 2 && originalValue.endsWith(quote);
  const allowsNewline = originalValue.includes('\n');

  // Line endings are normalized to `\n` before parsing, so a raw `\r` would be lost.
  if (value.includes('\r')) {
    return null;
  }

  // Without quotes, `#` starts a comment, a newline ends the value, outer spaces are trimmed
  // and a leading quote can make dotenv read it as a quoted value.
  if (!isQuoted) {
    const isSafeUnquoted = !value.includes('#') && !value.includes('\n') && value === value.trim() && !QUOTES.includes(value[0]);
    return isSafeUnquoted ? value : null;
  }

  // An unescaped quote would close the value early, and a trailing `\` would escape the closing quote.
  const hasUnescapedQuote = value.split('').some((char, index) => char === quote && value[index - 1] !== '\\');
  if (hasUnescapedQuote || value.endsWith('\\')) {
    return null;
  }

  if (quote === '"') {
    // dotenv would turn a literal `\n` or `\r` typed by the user into a real line break.
    if (/\\[nr]/.test(value)) {
      return null;
    }
    const content = allowsNewline ? value : value.replace(/\n/g, '\\n');
    return `"${content}"`;
  }

  if (value.includes('\n') && !allowsNewline) {
    return null;
  }
  return `${quote}${value}${quote}`;
};

const removeEntryEdit = (content: string, entry: DotenvEntry): Edit => {
  // Search from the end of the value, because a quoted value can span several lines.
  const newlineIndex = content.indexOf('\n', entry.valueEnd);
  if (newlineIndex !== -1) {
    return { start: entry.lineStart, end: newlineIndex + 1, replacement: '' };
  }
  // Last line without a newline after it: remove the newline before it, so no empty line is left at the end.
  const start = entry.lineStart > 0 ? entry.lineStart - 1 : 0;
  return { start, end: content.length, replacement: '' };
};

export const parseDotenv = (content: string): Record<string, string> => {
  const parsed: Record<string, string> = {};
  findEntries(content.replace(/\r\n?/g, '\n')).forEach((entry) => {
    parsed[entry.name] = parseDotenvValue(entry.rawValue);
  });
  return parsed;
};

// Updates only the variables that changed and keeps comments, blank lines and formatting as they are.
// Building the file from the variables alone would drop everything that is not a `KEY=value` line.
export const patchDotenv = (content: string, variables: DotenvVariable[]): string => {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  // dotenv also normalizes line endings before parsing. The original line endings are restored at the end.
  const normalized = content.replace(/\r\n?/g, '\n');

  const nextValues = new Map<string, string>();
  (Array.isArray(variables) ? variables : [])
    .filter((v) => v.name && v.name.trim() !== '')
    .forEach((v) => nextValues.set(v.name, v.value || ''));

  const entries = findEntries(normalized);
  // When a name is repeated, dotenv loads the last one. Only that entry is updated, earlier ones stay as they are.
  const lastEntryIndexByName = new Map<string, number>();
  entries.forEach((entry, index) => lastEntryIndexByName.set(entry.name, index));

  const edits: Edit[] = [];
  entries.forEach((entry, index) => {
    if (!nextValues.has(entry.name)) {
      edits.push(removeEntryEdit(normalized, entry));
      return;
    }

    const isLoadedEntry = lastEntryIndexByName.get(entry.name) === index;
    const nextValue = nextValues.get(entry.name) as string;
    if (!isLoadedEntry || parseDotenvValue(entry.rawValue) === nextValue) {
      return;
    }

    const originalValue = entry.rawValue.trim();
    const replacement = serializeInOriginalStyle(nextValue, originalValue) ?? serializeDotenvValue(nextValue);
    edits.push({ start: entry.valueStart, end: entry.valueEnd, replacement });
  });

  // Edit offsets point into the original content, so apply them from the end of the file to the start.
  // When two edits start at the same offset (empty value followed by a deleted entry), the deletion goes first,
  // otherwise the inserted value shifts the text and the deletion removes the wrong characters.
  let patched = normalized;
  edits
    .sort((a, b) => b.start - a.start || b.end - a.end)
    .forEach((edit) => {
      patched = patched.slice(0, edit.start) + edit.replacement + patched.slice(edit.end);
    });

  const addedLines = Array.from(nextValues.entries())
    .filter(([name]) => !lastEntryIndexByName.has(name))
    .map(([name, value]) => `${name}=${serializeDotenvValue(value)}`);

  if (addedLines.length) {
    if (patched === '') {
      patched = addedLines.join('\n');
    } else if (patched.endsWith('\n')) {
      patched += addedLines.map((line) => `${line}\n`).join('');
    } else {
      patched += `\n${addedLines.join('\n')}`;
    }
  }

  // Some files load wrong values after patching. Example: adding KEY=v below an empty `KEY:` loads KEY as "KEY=v".
  // So parse the result again, and if names or values are wrong, rewrite the whole file. This loses the formatting
  // but saves the right values.
  const rewritten = jsonToDotenv(variables);
  const patchedValues = parseDotenv(patched);
  const rewrittenValues = parseDotenv(rewritten);
  const loadedNames = Object.keys(patchedValues);
  const hasSameNames = loadedNames.length === nextValues.size && loadedNames.every((name) => nextValues.has(name));
  // Some values cannot be written exactly in any quote style. A rewrite gives the same wrong value for those,
  // so accept the patch and keep the formatting.
  const hasSameValues = loadedNames.every(
    (name) => patchedValues[name] === nextValues.get(name) || patchedValues[name] === rewrittenValues[name]
  );
  if (!hasSameNames || !hasSameValues) {
    return rewritten;
  }

  return eol === '\r\n' ? patched.replace(/\n/g, '\r\n') : patched;
};
