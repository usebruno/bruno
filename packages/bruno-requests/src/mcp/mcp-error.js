/**
 * Flattens SDK, network and process errors into a plain object that survives IPC.
 * A plain object with a message of its own has been flattened already and is returned as it is.
 * @returns {{ message: string, code?: string|number, status?: number, data?: unknown, exitCode?: number, stderr?: string }}
 */
export const toMcpError = (error) => {
  // Read from the tag, not `instanceof`: errors raised by child processes can come from another JavaScript realm.
  const tag = Object.prototype.toString.call(error);
  if (tag === '[object Object]' && Object.hasOwn(error, 'message')) return error;

  // The numeric code of a DOMException is a legacy one; its name says what happened.
  const code = tag === '[object DOMException]' ? error.name : error?.code;

  // An error from the server has a numeric JSON-RPC code, and its data is the server's own. Otherwise
  // the data is what the SDK knows of an HTTP response.
  const isServerError = typeof code === 'number';
  const details = {
    message: error?.message || String(error),
    code,
    status: isServerError ? undefined : error?.data?.status,
    data: isServerError ? error.data : error?.data?.text ?? error?.data
  };

  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined && value !== null));
};
