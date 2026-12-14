// A worker that parsed a spec on file selection and keeps it for the conversion that follows.
let session = null;

const startWorker = () => new Worker(new URL('./worker.js', import.meta.url));

const request = (worker, message) => {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) {
        reject(new Error(data.error));
      } else {
        resolve(data);
      }
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(message);
  });
};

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

export const convertOpenapiInWorker = async ({ spec, text }, options) => {
  const reuse = session !== null && text !== undefined && session.text === text;
  const worker = reuse ? session.worker : startWorker();
  if (reuse) {
    session = null;
  }
  try {
    const { collection } = await request(worker, reuse ? { op: 'convert', options } : { op: 'convert', spec, text, options });
    return collection;
  } finally {
    worker.terminate();
  }
};
