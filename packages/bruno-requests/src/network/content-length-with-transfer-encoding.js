// Agents whose responses may have both Content-Length and Transfer-Encoding
const kLenientChunkedLength = Symbol.for('bruno.lenientChunkedLength');

/**
 * Lets Node's HTTP parser accept Content-Length together with Transfer-Encoding, for requests on marked agents only.
 * Node builds a parser for every response with a bitmask of "lenient" flags and has no public option to turn on
 * just this one (insecureHTTPParser turns on all of them), so we wrap HTTPParser.prototype.initialize from the
 * internal _http_common and add the kLenientChunkedLength bit when the request's agent is marked.
 * Patches only on the first call. later calls just return true. If this Node version doesn't have these internals,
 * nothing is patched and it returns false, so responses with both headers keep failing as they do without these changes.
 */
const patchHttpParser = () => {
  let HTTPParser;
  try {
    // _http_common is Node's internal module that holds the class which parses every HTTP response
    ({ HTTPParser } = require('_http_common'));
  } catch (err) {
    return false;
  }
  if (HTTPParser?.prototype?.initialize?.[kLenientChunkedLength]) {
    return true;
  }

  /*
   * kLenientChunkedLength and HTTPParser.prototype.initialize are Node internals, not public API, so they can
   * change between Node and Electron versions. If either is missing, bail out instead of wrapping a method
   * that does not exist, which would throw on every response; requests then stay strict as before.
   */
  if (
    typeof HTTPParser?.kLenientChunkedLength !== 'number'
    || typeof HTTPParser.prototype.initialize !== 'function'
  ) {
    return false;
  }

  const originalInitialize = HTTPParser.prototype.initialize;
  const wrappedInitialize = function (type, resource, maxHeaderSize, lenientFlags, ...rest) {
    const isMarkedRequest = resource?.req?.agent?.[kLenientChunkedLength] === true;
    // Requests on marked agents also accept Content-Length with Transfer-Encoding; every other flag is unchanged
    const flagsForRequest = isMarkedRequest && typeof lenientFlags === 'number'
      ? lenientFlags | HTTPParser.kLenientChunkedLength
      : lenientFlags;
    return originalInitialize.bind(this)(type, resource, maxHeaderSize, flagsForRequest, ...rest);
  };

  wrappedInitialize[kLenientChunkedLength] = true;
  HTTPParser.prototype.initialize = wrappedInitialize;
  return true;
};

const hasContentLengthWithTransferEncoding = (response) =>
  response?.headers?.['content-length'] !== undefined && response.headers['transfer-encoding'] !== undefined;

// Node's strict parser rejects a response with both headers (#1680); curl reads it using Transfer-Encoding, so we do too.
// agent-cache calls this for every agent it builds.
export const markAgentLenient = (agent) => {
  if (!agent || !patchHttpParser()) {
    return;
  }
  agent[kLenientChunkedLength] = true;

  /*
   * RFC 9112 6.3: a response with both headers "ought to be handled as an error", so its connection is closed instead
   * of being reused. The Agent's 'free' event hands a finished socket to a queued request or the keep-alive pool,
   * so it is destroyed before that. socket._httpMessage is the request whose response just ended.
   */
  if (typeof agent.prependListener === 'function') {
    agent.prependListener('free', (socket) => {
      if (hasContentLengthWithTransferEncoding(socket?._httpMessage?.res)) {
        socket.destroy();
      }
    });
  }
};
