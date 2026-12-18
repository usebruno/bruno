import { request } from './request';
import { validateBatches } from './validate-batches';

// A worker that parsed a spec on file selection and keeps it for the conversion that follows.
let session = null;

const startWorker = () => new Worker(new URL('./worker.js', import.meta.url));

const startValidateWorker = () => new Worker(new URL('./validate-worker.js', import.meta.url));

export const releaseOpenapiWorker = () => {
  session?.worker.terminate();
  session = null;
};

// Resolves to `{ summary }` for an OpenAPI spec, which the worker keeps, or to `{ data }` for anything else.
export const parseSpecInWorker = async (text, isJson) => {
  releaseOpenapiWorker();
  const worker = startWorker();
  try {
    const result = await request(worker, { op: 'parse', text, isJson });
    if (result.summary) {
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
export const convertOpenapiInWorker = async ({ spec, text }, options) => {
  const reuse = session !== null && text !== undefined && session.text === text;
  const worker = reuse ? session.worker : startWorker();
  if (reuse) {
    session = null;
  }
  let result;
  try {
    result = await request(worker, reuse ? { op: 'convert', options } : { op: 'convert', spec, text, options });
  } finally {
    worker.terminate();
  }
  const { collection, batches, workerCount } = result;
  return batches ? { ...collection, itemsJson: await validateBatches(batches, workerCount, startValidateWorker) } : collection;
};
