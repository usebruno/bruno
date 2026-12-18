import { itemSchema } from '@usebruno/schema';

// Validates top-level collection items one by one, as collectionSchema would, and returns them as JSON strings.
// Each item is let go of once validated, so the caller's array is emptied as it goes.
export const validateItems = (items, start = 0) => {
  const json = [];
  for (let i = 0; i < items.length; i++) {
    try {
      json.push(JSON.stringify(itemSchema.validateSync(items[i], { path: `items[${start + i}]` })));
    } catch (err) {
      return { error: err.message, index: start + i };
    }
    items[i] = null;
  }
  return { json };
};

// Validates a UTF-8 JSON array of the items from index `start` on, and returns them comma-separated in UTF-8.
export const validateItemsJson = (bytes, start) => {
  const result = validateItems(JSON.parse(new TextDecoder().decode(bytes)), start);
  return result.error ? result : { json: new TextEncoder().encode(result.json.join(',')) };
};
