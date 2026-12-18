const COMMA = 44;
const OPEN_BRACKET = 91;
const CLOSE_BRACKET = 93;

// Splits items into at most `count` batches of neighbouring items with similar numbers of requests and folders.
export const splitIntoBatches = (nodeCounts, count) => {
  const total = nodeCounts.reduce((sum, nodes) => sum + nodes, 0);
  const batches = [];
  let start = 0;
  let nodes = 0;
  for (let i = 0; i < nodeCounts.length; i++) {
    nodes += nodeCounts[i];
    if (batches.length < count - 1 && nodes >= (total * (batches.length + 1)) / count) {
      batches.push({ start, end: i + 1 });
      start = i + 1;
    }
  }
  if (start < nodeCounts.length) {
    batches.push({ start, end: nodeCounts.length });
  }
  return batches;
};

// Joins comma-separated UTF-8 runs of JSON items into one JSON array.
export const joinItemsJson = (runs) => {
  const bytes = new Uint8Array(runs.reduce((size, run) => size + run.length, 0) + runs.length + 1);
  bytes[0] = OPEN_BRACKET;
  let offset = 1;
  runs.forEach((run, i) => {
    if (i > 0) {
      bytes[offset++] = COMMA;
    }
    bytes.set(run, offset);
    offset += run.length;
  });
  bytes[offset] = CLOSE_BRACKET;
  return bytes;
};
