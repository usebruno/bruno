export interface McpError {
  message: string;
  code?: string | number;
  status?: number;
  data?: unknown;
  exitCode?: number;
  stderr?: string;
}

// What is read from whatever was thrown.
interface ThrownError {
  name?: string;
  message?: string;
  code?: string | number;
  data?: unknown;
  cause?: unknown;
  errors?: ThrownError[];
}

// `fetch` says only "fetch failed": what went wrong is down its chain of causes.
const findRootCause = (thrown: ThrownError | null | undefined) => {
  let cause = (thrown?.cause ?? (thrown?.data as ThrownError | undefined)?.cause) as ThrownError | undefined;
  let message: string | undefined;
  for (let depth = 0; cause && depth < 5; depth++) {
    // Failing on every address of a host gives an AggregateError with no message of its own.
    message = cause.message || cause.errors?.[0]?.message || message;
    cause = cause.cause as ThrownError | undefined;
  }
  return message;
};

/**
 * Flattens SDK, network and process errors into a plain object that survives IPC.
 * A plain object whose own message survives copying has been flattened already and is returned as it is.
 */
export const toMcpError = (error: unknown): McpError => {
  // Read from the tag, not `instanceof`: errors raised by child processes can come from another JavaScript realm.
  const tag = Object.prototype.toString.call(error);
  if (tag === '[object Object]' && Object.prototype.propertyIsEnumerable.call(error, 'message')) return error as McpError;

  const thrown = error as ThrownError | null | undefined;
  // The numeric code of a DOMException is a legacy one; its name says what happened.
  const code = tag === '[object DOMException]' ? thrown?.name : thrown?.code;

  // An error from the server has a numeric JSON-RPC code, and its data is the server's own. Otherwise
  // the data is what the SDK knows of an HTTP response.
  const isServerError = typeof code === 'number';
  const response = thrown?.data as { status?: number; text?: unknown; cause?: unknown } | undefined;
  const message = thrown?.message || String(error);
  const rootCause = isServerError ? undefined : findRootCause(thrown);
  const details = {
    message: rootCause && !message.includes(rootCause) ? `${message}: ${rootCause}` : message,
    code,
    status: isServerError ? undefined : response?.status,
    // A cause is an Error, which reaches the app as an empty object; its message is in the one above.
    data: isServerError ? thrown?.data : response?.text ?? (response?.cause ? undefined : thrown?.data)
  };

  // A server can send `data: null`, which is not the same as sending none.
  const present = Object.entries(details).filter(([key, value]) =>
    value !== undefined && (value !== null || (key === 'data' && isServerError))
  );
  return Object.fromEntries(present) as unknown as McpError;
};
