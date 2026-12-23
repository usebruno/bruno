// One line per item, each folder before its own items, after a line with the rest of the tree: the renderer parses
// it in slices, however large a folder is. An item's line starts with its depth.
const treePayload = (collectionUid, { items = [], ...tree }) => {
  const lines = [JSON.stringify({ collectionUid, tree })];
  const addItems = (items, depth) => {
    for (const item of items) {
      if (Array.isArray(item.items)) {
        lines.push(`${depth}${JSON.stringify({ ...item, items: [] })}`);
        addItems(item.items, depth + 1);
      } else {
        lines.push(`${depth}${JSON.stringify(item)}`);
      }
    }
  };
  addItems(items, 0);
  return lines.join('\n');
};

module.exports = { treePayload };
