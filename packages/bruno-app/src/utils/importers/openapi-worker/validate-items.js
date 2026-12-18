import { itemSchema } from '@usebruno/schema';

// Validates top-level collection items one by one, as collectionSchema would, and returns them as JSON strings.
export const validateItems = (items, indexes) => {
  const json = [];
  for (let i = 0; i < items.length; i++) {
    try {
      json.push(JSON.stringify(itemSchema.validateSync(items[i], { path: `items[${indexes[i]}]` })));
    } catch (err) {
      return { error: err.message, index: indexes[i] };
    }
  }
  return { json };
};
