import { joinItemsJson } from './items-json';
import { postToWorker } from './post-to-worker';

// Validates batches of items in a few workers, each taking the next batch when done with one, and joins them
// into UTF-8 JSON. The first invalid item, in collection order, fails the import, as collectionSchema would.
export const validateBatches = async (batches, workerCount, startValidator) => {
  const validated = new Array(batches.length);
  const invalid = [];
  let next = 0;
  let stopped = false;
  const workers = [];

  const runWorker = async () => {
    const worker = startValidator();
    workers.push(worker);
    try {
      while (next < batches.length && invalid.length === 0 && !stopped) {
        const index = next++;
        const batch = batches[index];
        batches[index] = null;
        const result = await postToWorker(worker, batch, [batch.json.buffer]);
        if (result.invalid) {
          invalid.push(result.invalid);
        } else {
          validated[index] = result.json;
        }
      }
    } finally {
      worker.terminate();
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(workerCount, batches.length) }, runWorker));
  } catch (err) {
    // stop the other workers, which may still be validating a batch, before the caller falls back
    stopped = true;
    workers.forEach((worker) => worker.terminate());
    throw err;
  }
  if (invalid.length > 0) {
    const first = invalid.reduce((a, b) => (b.index < a.index ? b : a));
    throw new Error(`The Collection has an invalid schema: ${first.error}`);
  }
  return joinItemsJson(validated);
};
