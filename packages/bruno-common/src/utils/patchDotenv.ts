import { DotenvVariable, jsonToDotenv, serializeDotenvValue } from './jsonToDotenv';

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

const serializeInOriginalStyle = (value: string, originalValue: string): string | null => {
  const quote = originalValue[0];
  const isQuoted = QUOTES.includes(quote) && originalValue.length >= 2 && originalValue.endsWith(quote);
  const allowsNewline = originalValue.includes('\n');

  if (value.includes('\r')) {
    return null;
  }

  if (!isQuoted) {
    const isSafeUnquoted = !value.includes('#') && !value.includes('\n') && value === value.trim() && !QUOTES.includes(value[0]);
    return isSafeUnquoted ? value : null;
  }

  const hasUnescapedQuote = value.split('').some((char, index) => char === quote && value[index - 1] !== '\\');
  if (hasUnescapedQuote || value.endsWith('\\')) {
    return null;
  }

  if (quote === '"') {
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
  const newlineIndex = content.indexOf('\n', entry.valueEnd);
  if (newlineIndex !== -1) {
    return { start: entry.lineStart, end: newlineIndex + 1, replacement: '' };
  }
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

export const patchDotenv = (content: string, variables: DotenvVariable[]): string => {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const normalized = content.replace(/\r\n?/g, '\n');

  const nextValues = new Map<string, string>();
  (Array.isArray(variables) ? variables : [])
    .filter((v) => v.name && v.name.trim() !== '')
    .forEach((v) => nextValues.set(v.name, v.value || ''));

  const entries = findEntries(normalized);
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

  const rewritten = jsonToDotenv(variables);
  const patchedValues = parseDotenv(patched);
  const rewrittenValues = parseDotenv(rewritten);
  const loadedNames = Object.keys(patchedValues);
  const hasSameNames = loadedNames.length === nextValues.size && loadedNames.every((name) => nextValues.has(name));
  const hasSameValues = loadedNames.every(
    (name) => patchedValues[name] === nextValues.get(name) || patchedValues[name] === rewrittenValues[name]
  );
  if (!hasSameNames || !hasSameValues) {
    return rewritten;
  }

  return eol === '\r\n' ? patched.replace(/\n/g, '\r\n') : patched;
};
