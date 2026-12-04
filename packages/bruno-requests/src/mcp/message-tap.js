export const MAX_MESSAGE_BYTES = 1048576;

// Backs up over the following bytes of a UTF-8 character, so that a cut does not split it.
const characterBoundary = (buffer, end) => {
  while ((buffer[end] & 0xc0) === 0x80) end--;
  return end;
};

const toLogEntry = (direction, message) => {
  const serialized = Buffer.from(JSON.stringify(message) ?? '');
  const truncated = serialized.length > MAX_MESSAGE_BYTES;

  return {
    direction,
    message: truncated ? serialized.subarray(0, characterBoundary(serialized, MAX_MESSAGE_BYTES)).toString('utf8') : message,
    truncated,
    timestamp: Date.now()
  };
};

/**
 * Observes a transport's traffic by patching the instance. The transport must not be wrapped or
 * subclassed: the SDK only probes a stdio server in a separate process for an exact StdioClientTransport.
 */
export const tapTransport = (transport, onMessage) => {
  // Reporting must never stop a message from being sent or handled.
  const observe = (direction, message) => {
    try {
      onMessage(toLogEntry(direction, message));
    } catch (error) {
      console.error(error);
    }
  };

  const send = transport.send.bind(transport);
  transport.send = (message, options) => {
    observe('sent', message);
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
          observe('received', message);
        }
        next(message, extra);
      });
    }
  });
};
