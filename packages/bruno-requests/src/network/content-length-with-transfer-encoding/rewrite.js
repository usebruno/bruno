import { wrapTransport } from './wrap-transport';

// Property set on a ClientRequest with the Content-Length the rewrite removed, so it can be put back after parsing
const REMOVED_CONTENT_LENGTH = '__removedContentLength';
const REWRITE_STATE = '__contentLengthRewriteState';
// Same as Node's default max header size; past it we stop buffering and let the parser report the error
const MAX_HEADER_BYTES = 16384;

/**
 * Removes Content-Length from the first response header block when Transfer-Encoding is chunked, before Node's
 * strict parser reads it, and records the removed value and its position on the request.
 */
const removeContentLengthBeforeParsing = (clientRequest) => {
  clientRequest.on('socket', (socket) => {
    if (!socket[REWRITE_STATE]) {
      const state = { request: null, buffer: null };
      socket[REWRITE_STATE] = state;
      const emit = socket.emit;

      socket.emit = function (event, chunk, ...rest) {
        if (event !== 'data' || !state.request) {
          return emit.call(this, event, chunk, ...rest);
        }

        const release = (data) => {
          state.request = null;
          state.buffer = null;
          return emit.call(this, 'data', data, ...rest);
        };

        const buffer = state.buffer ? Buffer.concat([state.buffer, chunk]) : chunk;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          if (buffer.length <= MAX_HEADER_BYTES) {
            state.buffer = buffer;
            return true;
          }
          return release(buffer);
        }

        const lines = buffer.subarray(0, headerEnd).toString('latin1').split('\r\n');
        if (!lines.some((line) => /^transfer-encoding:.*chunked/i.test(line))) {
          return release(buffer);
        }

        const keptLines = lines.filter((line, index) => {
          if (index === 0 || !/^content-length:/i.test(line)) {
            return true;
          }
          if (!state.request[REMOVED_CONTENT_LENGTH]) {
            // Position counts distinct header names before it, matching the keys of Node's parsed headers object
            const namesBefore = new Set(lines.slice(1, index).map((name) => name.slice(0, name.indexOf(':')).trim().toLowerCase()));
            state.request[REMOVED_CONTENT_LENGTH] = { position: namesBefore.size, value: line.slice(line.indexOf(':') + 1).trim() };
          }
          return false;
        });

        return release(Buffer.concat([Buffer.from(keptLines.join('\r\n'), 'latin1'), buffer.subarray(headerEnd)]));
      };
    }
    socket[REWRITE_STATE].request = clientRequest;
  });
};

/**
 * Puts the removed Content-Length back into the parsed headers at its original position, so the user sees what the
 * server sent. Done on the headers object, not rawHeaders: Node builds headers from a count fixed at parse time,
 * so inserting into rawHeaders would drop the last header.
 */
const restoreRemovedContentLength = (clientRequest, response) => {
  const removed = clientRequest[REMOVED_CONTENT_LENGTH];
  if (!removed) {
    return;
  }
  const entries = Object.entries(response.headers);
  entries.splice(removed.position, 0, ['content-length', removed.value]);
  response.headers = Object.fromEntries(entries);
};

export const applyRewrite = (config) => {
  wrapTransport(config, removeContentLengthBeforeParsing, restoreRemovedContentLength);
};
