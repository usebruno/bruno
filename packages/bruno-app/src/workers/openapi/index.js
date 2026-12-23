import { createWorker, postToWorker } from './post-to-worker';
import { validateBatches } from './validate-batches';

// A worker that parsed a spec on file selection and keeps it for the conversion that follows.
let session = null;
let latestParse = 0;
// Summaries stand in for specs that only the worker holds
const summaries = new WeakSet();

export const isSpecSummary = (data) => data !== null && typeof data === 'object' && summaries.has(data);

const startWorker = () => createWorker(() => new Worker(new URL('./worker.js', import.meta.url)));

const startValidateWorker = () => createWorker(() => new Worker(new URL('./validate-worker.js', import.meta.url)));

export const releaseOpenapiWorker = () => {
  session?.worker.terminate();
  session = null;
};

// Resolves to `{ summary }` for an OpenAPI spec, which the worker keeps, or to `{ data }` for anything else.
export const parseSpecInWorker = async (text, isJson) => {
  releaseOpenapiWorker();
  const parse = ++latestParse;
  const worker = startWorker();
  try {
    const result = await postToWorker(worker, { op: 'parse', text, isJson });
    if (result.summary) {
      summaries.add(result.summary);
    }
    // only the latest parse keeps its worker; a summary without one is converted from the text
    if (result.summary && parse === latestParse) {
      session = { worker, text };
    } else {
      worker.terminate();
    }
    return result;
  } catch (err) {
    worker.terminate();
    throw err;
  }
};

// The conversion worker ends before validation starts, so the validation workers reuse its memory.
// A summary is converted from the worker's own copy of the spec, or else from the text; anything else as given.
export const convertOpenapiInWorker = async ({ spec, text }, options) => {
  const fromText = isSpecSummary(spec);
  const reuse = fromText && session !== null && session.text === text;
  const worker = reuse ? session.worker : startWorker();
  if (reuse) {
    session = null;
  }
  let message = { op: 'convert', options };
  if (!reuse) {
    message = fromText ? { ...message, text } : { ...message, spec };
  }
  let result;
  try {
    result = await postToWorker(worker, message);
  } finally {
    worker.terminate();
  }
  const { collection, batches, workerCount } = result;
  return batches ? { ...collection, itemsJson: await validateBatches(batches, workerCount, startValidateWorker) } : collection;
};
