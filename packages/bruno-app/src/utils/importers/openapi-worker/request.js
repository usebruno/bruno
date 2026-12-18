// Posts a message to a worker and resolves to its reply, or rejects with the error it reports.
export const request = (worker, message, transfer = []) => {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) {
        reject(new Error(data.error));
      } else {
        resolve(data);
      }
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.onmessageerror = () => reject(new Error('The worker sent a message that could not be read'));
    worker.postMessage(message, transfer);
  });
};
