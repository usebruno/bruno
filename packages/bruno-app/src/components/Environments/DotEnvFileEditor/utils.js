import { uuid } from 'utils/common';
import { utils } from '@usebruno/common';

export const variablesToRaw = (variables, rawContent) => {
  return rawContent ? utils.patchDotenv(rawContent, variables) : utils.jsonToDotenv(variables);
};

export const rawToVariables = (rawContent) => {
  if (!rawContent || rawContent.trim() === '') {
    return [];
  }

  return Object.entries(utils.parseDotenv(rawContent)).map(([name, value]) => ({
    uid: uuid(),
    name,
    value,
    enabled: true,
    secret: false
  }));
};

export const MIN_TABLE_HEIGHT = 35 * 2;
