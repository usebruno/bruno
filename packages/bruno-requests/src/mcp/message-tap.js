export const MAX_MESSAGE_BYTES = 1048576;

const toLogEntry = (direction, message) => {
  const serialized = Buffer.from(JSON.stringify(message) ?? '');
  const truncated = serialized.length > MAX_MESSAGE_BYTES;

  return {
    direction,
    message: truncated ? serialized.subarray(0, MAX_MESSAGE_BYTES).toString('utf8') : message,
    truncated,
    timestamp: Date.now()
  };
};

/**
 * Observes a transport's traffic by patching the instance. The transport must not be wrapped or
 * subclassed: the SDK only probes a stdio server in a separate process for an exact StdioClientTransport.
 */
export const tapTransport = (transport, onMessage) => {
  const send = transport.send.bind(transport);
  transport.send = (message, options) => {
    onMessage(toLogEntry('sent', message));
    return send(message, options);
  };

  // The SDK chains handlers, so one message can pass through more than one wrapper.
  const seen = new WeakSet();
  let handler;

  Object.defineProperty(transport, 'onmessage', {
    configurable: true,
    enumerable: true,
    get: () => handler,
    set: (next) => {
      handler = next && ((message, extra) => {
        if (!seen.has(message)) {
          seen.add(message);
          onMessage(toLogEntry('received', message));
        }
        next(message, extra);
      });
    }
  });
};
