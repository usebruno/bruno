// The worker itself failed (it could not load, or crashed), as opposed to reporting an error in what it was given
export const workerFailed = (message) => Object.assign(new Error(message || 'The worker failed'), { workerFailed: true });

// Runs `create`, which makes a worker, marking an error it throws as a failure of the worker
export const createWorker = (create) => {
  try {
    return create();
  } catch (err) {
    throw workerFailed(err.message);
  }
};

// Posts a message to a worker and resolves to its reply, or rejects with the error it reports.
export const postToWorker = (worker, message, transfer = []) => {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) {
        reject(new Error(data.error));
      } else {
        resolve(data);
      }
    };
    worker.onerror = (event) => reject(workerFailed(event.message));
    worker.onmessageerror = () => reject(workerFailed('The worker sent a message that could not be read'));
    worker.postMessage(message, transfer);
  });
};
