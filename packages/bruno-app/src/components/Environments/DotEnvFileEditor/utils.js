import { uuid } from 'utils/common';
import { utils } from '@usebruno/common';

export const variablesToRaw = (variables, rawContent) => {
  return rawContent ? utils.patchDotenv(rawContent, variables) : utils.jsonToDotenv(variables);
};

export const rawToVariables = (rawContent) => {
  if (!rawContent || rawContent.trim() === '') {
    return [];
  }

  const variables = [];
  const lines = rawContent.split('\n');

  for (const line of lines) {
    const trimmedLine = line.trim();

    if (!trimmedLine || trimmedLine.startsWith('#')) {
      continue;
    }

    const equalIndex = trimmedLine.indexOf('=');
    if (equalIndex === -1) {
      continue;
    }

    const name = trimmedLine.substring(0, equalIndex).trim();
    let value = trimmedLine.substring(equalIndex + 1);

    if (value.startsWith('\'') && value.endsWith('\'')) {
      // Single-quoted values are fully literal in dotenv — no unescaping
      value = value.slice(1, -1);
    } else if (value.startsWith('`') && value.endsWith('`')) {
      // Backtick-quoted values are fully literal in dotenv — no unescaping
      value = value.slice(1, -1);
    } else if (value.startsWith('"') && value.endsWith('"')) {
      // Double-quoted values: unescape \", \n, and \r (the escapes we produce)
      value = value.slice(1, -1);
      value = value.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\r/g, '\r');
    }

    if (name) {
      variables.push({
        uid: uuid(),
        name,
        value,
        enabled: true,
        secret: false
      });
    }
  }

  return variables;
};

export const MIN_TABLE_HEIGHT = 35 * 2;
