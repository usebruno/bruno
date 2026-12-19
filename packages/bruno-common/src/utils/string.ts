export const toDisplayString = (value: unknown, fallback = '', indentation = 2): string => {
  if (value == null || value === '') return fallback;

  if (typeof value === 'string') return value;

  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, indentation);
    } catch {
      return fallback;
    }
  }

  return String(value);
};

/**
 * Converts CRLF and lone CR line endings to LF.
 * Non-string input (e.g. a YAML scalar parsed as a number) is returned untouched.
 */
export const normalizeLineEndings = (text: string): string => {
  if (typeof text !== 'string') {
    return text;
  }
  return text.replace(/\r\n?/g, '\n');
};

// Run after comment removal. Replace commas with spaces to preserve JSON error locations.
export const stripTrailingJsonCommas = (text: string): string => {
  if (!/,[ \t\r\n]*[}\]]/.test(text)) {
    return text;
  }

  let inString = false;
  let previous = '';
  let start = 0;
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') {
        i++;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === ',' && previous && !'[{,:'.includes(previous)) {
      let next = i + 1;
      while (next < text.length && /[ \t\r\n]/.test(text[next])) {
        next++;
      }
      if (text[next] === '}' || text[next] === ']') {
        result += text.slice(start, i) + ' ';
        start = i + 1;
      }
    }
    if (!/[ \t\r\n]/.test(char)) {
      previous = char;
    }
  }
  return result + text.slice(start);
};
