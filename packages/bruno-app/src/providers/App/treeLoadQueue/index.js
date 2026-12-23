// A collection tree arrives as lines of JSON: the tree without its items, then one item per line, each after its
// folder and starting with its depth (see bruno-electron's tree-payload.js).
// Large trees are parsed in slices so the UI keeps painting, and frozen as they go, which lets Immer skip them.
const SLICE_MS = 8;
const SYNC_MAX_LENGTH = 256 * 1024;

// Tree loads, and the events that must follow them, run in order per collection, each after the previous one
// even if it failed
const queues = new Map();
// The latest tree load per collection; a failed one stays until a later load replaces it
const treeLoads = new Map();
// How many times each collection was removed: reopening one reuses its uid
const removals = new Map();

// Returns a function that tells whether the collection has stayed open since
export const trackCollection = (collectionUid) => {
  const removal = removals.get(collectionUid);
  return () => removals.get(collectionUid) === removal;
};

// Drops the queued work of a removed collection, so it can't reach one opened again from the same path
export const dropTreeLoads = (collectionUid) => {
  removals.set(collectionUid, (removals.get(collectionUid) || 0) + 1);
  queues.delete(collectionUid);
  treeLoads.delete(collectionUid);
};

const enqueue = (collectionUid, task) => {
  const isCurrent = trackCollection(collectionUid);
  const result = (queues.get(collectionUid) || Promise.resolve()).then(() => {
    if (isCurrent()) return task(isCurrent);
  });
  const settled = result.then(() => {}, (err) => {
    console.error(`Failed to load the tree of collection ${collectionUid}`, err);
  });
  queues.set(collectionUid, settled);
  settled.then(() => {
    if (queues.get(collectionUid) === settled) {
      queues.delete(collectionUid);
    }
  });
  return result;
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

// `openLists[depth]` is the list that an item of that depth goes into
const parseItem = (line, openLists) => {
  const start = line.indexOf('{');
  const depth = Number(line.slice(0, start));
  const item = JSON.parse(line.slice(start));
  openLists[depth].push(item);
  openLists[depth + 1] = item.items;
  return item;
};

const parseItemsInSlices = async (lines, isCurrent) => {
  const items = [];
  const openLists = [items];
  let deadline = performance.now() + SLICE_MS;
  for (let i = 1; i < lines.length; i++) {
    const item = parseItem(lines[i], openLists);
    // a folder is still being filled; it is frozen with the tree
    if (!item.items) deepFreeze(item);
    if (performance.now() > deadline) {
      await yieldToBrowser();
      if (!isCurrent()) return null;
      deadline = performance.now() + SLICE_MS;
    }
  }
  return items;
};

export const loadTreePayload = (payload, onLoaded) => {
  const lines = payload.split('\n');
  const { collectionUid, tree } = JSON.parse(lines[0]);

  if (payload.length <= SYNC_MAX_LENGTH && !queues.has(collectionUid)) {
    treeLoads.delete(collectionUid);
    tree.items = [];
    const openLists = [tree.items];
    lines.slice(1).forEach((line) => parseItem(line, openLists));
    onLoaded({ collectionUid, tree });
    return;
  }

  const load = enqueue(collectionUid, async (isCurrent) => {
    const items = await parseItemsInSlices(lines, isCurrent);
    if (!items) return;
    tree.items = items;
    onLoaded({ collectionUid, tree: deepFreeze(tree) });
  });
  treeLoads.set(collectionUid, load);
  load.then(() => {
    if (treeLoads.get(collectionUid) === load) {
      treeLoads.delete(collectionUid);
    }
  }, () => {});
};

// Runs `task` once the trees already received for the collection are in the store
export const afterTreeLoads = (collectionUid, task) => {
  if (queues.has(collectionUid)) {
    enqueue(collectionUid, task);
  } else {
    task();
  }
};

// Rejects if the latest tree of the collection failed to load
export const whenTreeLoaded = (collectionUid) => treeLoads.get(collectionUid) || Promise.resolve();
