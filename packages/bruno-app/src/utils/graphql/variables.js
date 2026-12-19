import { applyEdits, modify } from 'jsonc-parser';
import stripJsonComments from 'strip-json-comments';
import { stripTrailingJsonCommas } from '@usebruno/common/utils';

export const parseVariables = (text) => JSON.parse(stripTrailingJsonCommas(stripJsonComments(text)));

export const mergeVariables = (text, previousNames, variables) => {
  const existing = text?.trim() ? parseVariables(text) : {};
  const merged = { ...existing, ...variables };
  for (const name of previousNames) {
    if (!Object.hasOwn(variables, name)) delete merged[name];
  }

  if (!text || stripJsonComments(text) === text) {
    return Object.keys(merged).length ? JSON.stringify(merged, null, 2) : '';
  }

  // Edit individual properties so unrelated comments and disabled variables survive.
  let updated = text;
  for (const name of new Set([...previousNames, ...Object.keys(variables)])) {
    const value = Object.hasOwn(merged, name) ? merged[name] : undefined;
    if (JSON.stringify(existing[name]) === JSON.stringify(value)) continue;
    if (value === undefined) {
      // jsonc-parser can leave a dangling comma when removing the only property.
      // Both helpers preserve offsets, so comments stay in the original text.
      const masked = stripJsonComments(updated);
      const normalized = stripTrailingJsonCommas(masked);
      updated = updated.replace(/,/g, (comma, offset) => masked[offset] !== normalized[offset] ? ' ' : comma);
    }
    updated = applyEdits(updated, modify(updated, [name], value, {}));
  }
  parseVariables(updated);
  return updated;
};
