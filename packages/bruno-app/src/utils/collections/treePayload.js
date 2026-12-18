// A collection tree arrives as lines of JSON: the tree without its items, then one top-level item per line.
// Large trees are parsed in slices so the UI keeps painting, and frozen as they go, which lets Immer skip them.
const SLICE_MS = 8;
const SYNC_MAX_LENGTH = 256 * 1024;

// Tree loads, and the events that must follow them, run in order per collection
const queues = new Map();

const enqueue = (collectionUid, task) => {
  const next = (queues.get(collectionUid) || Promise.resolve()).then(task).catch((err) => {
    console.error(`Failed to load the tree of collection ${collectionUid}`, err);
  });
  queues.set(collectionUid, next);
  next.then(() => {
    if (queues.get(collectionUid) === next) {
      queues.delete(collectionUid);
    }
  });
  return next;
};

const deepFreeze = (value) => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

// a timer, unlike scheduler.yield, lets the browser paint before the next slice
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

const parseItemsInSlices = async (lines) => {
  const items = [];
  let deadline = performance.now() + SLICE_MS;
  for (let i = 1; i < lines.length; i++) {
    items.push(deepFreeze(JSON.parse(lines[i])));
    if (performance.now() > deadline) {
      await yieldToBrowser();
      deadline = performance.now() + SLICE_MS;
    }
  }
  return items;
};

export const loadTreePayload = (payload, onLoaded) => {
  const lines = payload.split('\n');
  const { collectionUid, tree } = JSON.parse(lines[0]);

  if (payload.length <= SYNC_MAX_LENGTH && !queues.has(collectionUid)) {
    tree.items = lines.slice(1).map((line) => JSON.parse(line));
    onLoaded({ collectionUid, tree });
    return;
  }

  enqueue(collectionUid, async () => {
    tree.items = await parseItemsInSlices(lines);
    onLoaded({ collectionUid, tree: deepFreeze(tree) });
  });
};

// Runs `task` once the trees already received for the collection are in the store
export const afterTreeLoads = (collectionUid, task) => {
  if (queues.has(collectionUid)) {
    enqueue(collectionUid, task);
  } else {
    task();
  }
};

export const whenTreeLoaded = (collectionUid) => queues.get(collectionUid) || Promise.resolve();
