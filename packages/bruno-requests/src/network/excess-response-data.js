// Agents whose connections drop bytes that arrive after a complete response
const kIgnoreExcessData = Symbol.for('bruno.ignoreExcessResponseData');

/**
 * Some servers send more bytes than their Content-Length says (#7121). Node reads the extra bytes as the start of
 * a new response and fails the request with "Parse Error: Expected HTTP/", even though the response it asked for
 * has already arrived in full. curl keeps the response and closes the connection ("Excess found"), so we do too.
 * Node has no option for this, so we wrap HTTPParser.prototype.initialize from the internal _http_common and, for
 * requests on marked agents, give each parser an execute that turns that error into a closed connection, but only
 * once the response is complete. Errors in the response itself are returned unchanged.
 * Patches only on the first call. Later calls just return true. If this Node version doesn't have these internals,
 * nothing is patched and it returns false, so such responses keep failing as they do without these changes.
 */
const patchHttpParser = () => {
  let HTTPParser;
  try {
    ({ HTTPParser } = require('_http_common'));
  } catch (err) {
    return false;
  }
  if (HTTPParser?.prototype?.initialize?.[kIgnoreExcessData]) {
    return true;
  }
  if (typeof HTTPParser?.prototype?.initialize !== 'function' || typeof HTTPParser.prototype.execute !== 'function') {
    return false;
  }

  const originalInitialize = HTTPParser.prototype.initialize;
  const originalExecute = HTTPParser.prototype.execute;

  // Parsers come from a pool and are initialized again for every response, so execute is reset each time
  const executeIgnoringExcess = function (req) {
    return function (...args) {
      const result = originalExecute.apply(this, args);
      // Checks the code instead of instanceof Error, which is false when the error comes from another realm (vm, Jest)
      if (typeof result?.code === 'string' && result.code.startsWith('HPE_') && req.res?.complete === true) {
        // The bytes after a complete response belong to no request: close the connection so it is not reused
        req.socket?.destroy();
        return typeof result.bytesParsed === 'number' ? result.bytesParsed : 0;
      }
      return result;
    };
  };

  const wrappedInitialize = function (type, resource, ...rest) {
    const req = resource?.req;
    if (req?.agent?.[kIgnoreExcessData] === true) {
      this.execute = executeIgnoringExcess(req);
    } else if (Object.prototype.hasOwnProperty.call(this, 'execute')) {
      delete this.execute;
    }
    return originalInitialize.call(this, type, resource, ...rest);
  };

  wrappedInitialize[kIgnoreExcessData] = true;
  HTTPParser.prototype.initialize = wrappedInitialize;
  return true;
};

// agent-cache calls this for every agent it builds.
export const markAgentIgnoresExcessData = (agent) => {
  if (!agent || !patchHttpParser()) {
    return;
  }
  agent[kIgnoreExcessData] = true;
};
