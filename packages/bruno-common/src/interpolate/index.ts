/**
 * The interpolation function expects a string with placeholders and an object with the values to replace the placeholders.
 * The keys passed can have dot notation too.
 *
 * Ex: interpolate('Hello, my name is ${user.name} and I am ${user.age} years old', {
 *  "user.name": "Bruno",
 *  "user": {
 *   "age": 6
 *  }
 * });
 * Output: Hello, my name is Bruno and I am 6 years old
 */

import { mockDataFunctions } from '../utils/faker-functions';
import { get, isPlainObject, mapValues } from 'lodash-es';

// regex to match {{$keyword}}
const MOCK_PATTERN = /\{\{\$(\w+)\}\}/g;
const JSON_SPECIAL_CHARS = /[\\\n\r\t\"]/;

const escapeJSONString = (str: string): string => {
  if (!JSON_SPECIAL_CHARS.test(str)) {
    return str;
  }

  return str
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\"/g, '\\"');
};

const prepareMock = (str: string, escapeJSONStrings: boolean): string => {
  return str.replace(MOCK_PATTERN, (match, keyword) => {
    let generatedValue = mockDataFunctions[keyword as keyof typeof mockDataFunctions]?.();

    if (generatedValue === undefined) {
      return match;
    }

    generatedValue = String(generatedValue);

    return escapeJSONStrings ? escapeJSONString(generatedValue) : generatedValue;
  });
};

const prepareMockObj = (
  obj: Record<string, any>,
  escapeJSONStrings: boolean
): Record<string, any> => {
  const processed: Record<string, any> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      processed[key] = prepareMock(value, escapeJSONStrings);
    } else if (isPlainObject(value)) {
      // plain object is used to skip special objects like Date, RegExp, etc.
      processed[key] = prepareMockObj(value, escapeJSONStrings);
    } else {
      processed[key] = value;
    }
  }

  return processed;
};

type InterpolateOptions = {
  escapeJSONStrings?: boolean;
  onUnresolved?: (name: string) => void;
};

const interpolate = (
  str: string,
  obj: Record<string, any>,
  options: InterpolateOptions = { escapeJSONStrings: false }
): string => {
  if (!str || typeof str !== 'string') {
    return str;
  }

  const { escapeJSONStrings, onUnresolved } = options;

  const preparedStr = prepareMock(str, escapeJSONStrings ?? false);

  if (!obj || typeof obj !== 'object') {
    return preparedStr;
  }
  // process the object with the mock data functions
  const preparedObj = prepareMockObj(obj, escapeJSONStrings ?? false);
  return replace(preparedStr, preparedObj, onUnresolved);
};

// Resolve nested names from the inside out. Keep the original expression for
// cache keys and diagnostics so an unresolved name never exposes inner values.
const replacePlaceholders = (str: string, resolve: (match: string, name: string) => string): string => {
  const simplePlaceholder = /\{\{([^}]+)\}\}/g;
  if (!/\{\{[^}]*\{\{/.test(str)) {
    return str.replace(simplePlaceholder, resolve);
  }

  const stack: { start: number; prefix: string }[] = [];
  let text = '';
  let cursor = 0;
  const delimiters = /\{\{|\}\}/g;
  let token;

  while ((token = delimiters.exec(str))) {
    const literal = str.slice(cursor, token.index);
    text += literal;
    // A lone closing brace ends the malformed group. Later placeholders
    // are independent and must survive even if another closing pair follows.
    if (stack.length && literal.includes('}')) {
      while (stack.length) {
        text = stack.pop()!.prefix + '{{' + text;
      }
    }
    cursor = delimiters.lastIndex;
    if (token[0] === '{{') {
      stack.push({ start: token.index, prefix: text });
      text = '';
      continue;
    }

    const parent = stack.pop();
    if (!parent) {
      text += '}}';
      continue;
    }
    const match = str.slice(parent.start, cursor);
    const complete = text.length > 0 && !text.includes('{{') && !text.includes('}');
    text = parent.prefix + (complete ? resolve(match, text) : match);
  }

  if (stack.length) {
    // An unmatched opener should not swallow independent placeholders after it.
    const [unclosed] = stack;
    return unclosed.prefix + str.slice(unclosed.start).replace(simplePlaceholder, resolve);
  }
  return text + str.slice(cursor);
};

const replace = (
  str: string,
  obj: Record<string, any>,
  onUnresolved?: (name: string) => void,
  visited = new Set<string>(),
  results = new Map<string, string>()
): string => {
  let resultStr = str;
  let matchFound = true;

  while (matchFound) {
    matchFound = false;
    resultStr = replacePlaceholders(resultStr, (match, placeholder) => {
      let replacement = get(obj, placeholder);
      if (typeof replacement === 'object' && replacement !== null) {
        replacement = JSON.stringify(replacement);
      }

      if (results.has(match)) {
        return results.get(match)!;
      }

      if (/\{\{[^}]+\}\}/.test(replacement) && !visited.has(match)) {
        visited.add(match);
        const result = replace(replacement, obj, onUnresolved, visited, results);
        results.set(match, result);

        matchFound = true;
        return result;
      }

      visited.add(match);
      if (replacement === undefined) {
        onUnresolved?.(match.slice(2, -2));
      }
      const result = replacement !== undefined ? replacement : match;
      results.set(match, result);

      matchFound = true;
      return result;
    });
  }

  return resultStr;
};

export const interpolateObject = (obj: unknown, variables: Record<string, any>): unknown => {
  const seen = new WeakSet<object>();
  const walk = (value: unknown): unknown => {
    if (value == null) return value;
    if (typeof value === 'string') {
      return interpolate(value, variables);
    }
    if (typeof value === 'object') {
      if (seen.has(value as object)) {
        throw new Error('Circular reference detected during interpolation.');
      }
      seen.add(value as object);
      try {
        if (Array.isArray(value)) {
          return value.map(walk);
        }
        if (isPlainObject(value)) {
          return mapValues(value as Record<string, unknown>, walk);
        }
        return value;
      } finally {
        seen.delete(value as object);
      }
    }
    return value;
  };
  return walk(obj);
};

export default interpolate;
