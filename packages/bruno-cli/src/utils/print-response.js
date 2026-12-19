const { Console } = require('console');
const chalk = require('chalk');

const PRINT_RESPONSE_MODES = ['body', 'headers', 'full'];

/**
 * The response body as bytes. Prefers the raw bytes the server sent, and falls back to the parsed body.
 *
 * @param {object} response - result.response as returned by runSingleRequest
 * @param {Buffer} [rawBody] - the raw body bytes (runSingleRequest's rawResponseBody)
 * @returns {Buffer}
 */
const getBodyBuffer = (response, rawBody) => {
  if (Buffer.isBuffer(rawBody)) return rawBody;

  const data = response?.data;
  if (data === undefined || data === null) return Buffer.alloc(0);
  if (Buffer.isBuffer(data)) return data;
  return Buffer.from(typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};

/**
 * Copy what printing needs out of a run result, so later changes to the result (such as the
 * reporter sanitization, which deletes bodies and headers in place) don't affect what gets printed.
 *
 * @param {object} result - a result as returned by runSingleRequest
 * @param {object} [options]
 * @param {string} [options.label] - shown on the separator line, e.g. 'users/get-user.bru'
 * @param {Buffer} [options.rawBody] - the raw body bytes
 */
const toPrintableResponse = (result, { label, rawBody } = {}) => {
  const response = result?.response;
  const hasResponse = Boolean(response) && !result?.skipped && typeof response.status === 'number';

  return {
    label: label || result?.test?.filename || result?.name || '',
    skipped: Boolean(result?.skipped),
    error: hasResponse ? null : result?.error || 'no response',
    response: hasResponse
      ? {
          status: response.status,
          statusText: response.statusText,
          httpVersion: response.httpVersion,
          headers: { ...response.headers },
          body: getBodyBuffer(response, rawBody)
        }
      : null
  };
};

// Node reports HTTP/2 as "2.0"; curl -i prints it as "HTTP/2".
const formatStatusLine = ({ httpVersion, status, statusText }) => {
  const version = httpVersion === '2.0' ? '2' : httpVersion || '1.1';
  return `HTTP/${version} ${status}${statusText ? ` ${statusText}` : ''}`;
};

const formatHeaders = (response) => {
  const headerLines = Object.entries(response.headers || {}).map(([key, value]) => {
    return `${key}: ${Array.isArray(value) ? value.join(', ') : value}`;
  });
  return [formatStatusLine(response), ...headerLines].join('\n');
};

const endsWithNewline = (buffer) => buffer.length > 0 && buffer[buffer.length - 1] === 0x0a;

const formatSeparator = ({ label, skipped, error, response }) => {
  let marker = '';
  if (skipped) marker = ' [skipped]';
  else if (!response) marker = ` [error: ${String(error).split('\n')[0]}]`;
  return `### ${label}${marker}\n`;
};

/**
 * Format a printable response (see toPrintableResponse) for stdout.
 *
 * With a single response in body mode the body is returned byte for byte, like curl, so binary
 * responses can be redirected to a file. With several responses each block starts with a
 * `### <path>` line (marked `[skipped]` or `[error: ...]` when there is no response) and ends
 * with a newline, so blocks don't run into each other.
 *
 * @param {object} printable
 * @param {object} [options]
 * @param {string} [options.mode] - 'body' | 'headers' | 'full'
 * @param {boolean} [options.multiple] - whether this is one of several printed responses
 * @returns {Buffer}
 */
const formatResponse = (printable, { mode = 'body', multiple = false } = {}) => {
  const { response } = printable;
  const parts = [];
  if (multiple) parts.push(Buffer.from(formatSeparator(printable)));
  if (!response) return Buffer.concat(parts);

  if (mode === 'headers') {
    parts.push(Buffer.from(`${formatHeaders(response)}\n`));
    return Buffer.concat(parts);
  }

  if (mode === 'full') parts.push(Buffer.from(`${formatHeaders(response)}\n\n`));

  parts.push(response.body);
  if ((multiple || mode === 'full') && !endsWithNewline(response.body)) parts.push(Buffer.from('\n'));

  return Buffer.concat(parts);
};

// Resolves once the chunk is handed off, so a later process.exit() can't cut piped output short.
const writeToStdout = (chunk) => new Promise((resolve) => process.stdout.write(chunk, () => resolve()));

/**
 * Prints the responses of a run to stdout.
 *
 * Separators are used as soon as more than one response is printed, which can happen with a
 * single selected request too (bru.setNextRequest() can run it again). When only one request
 * was selected, the first response is therefore held back until either a second one arrives
 * (both get separators) or the run ends (it is printed on its own, byte for byte).
 *
 * @param {object} [options]
 * @param {string} [options.mode] - 'body' | 'headers' | 'full'
 * @param {boolean} [options.multiple] - true when more than one request was selected to run
 * @param {function(Buffer): Promise} [options.write]
 */
const createResponsePrinter = ({ mode = 'body', multiple = false, write = writeToStdout } = {}) => {
  let printedCount = 0;
  let pending = null;

  const emit = async (printable, asMultiple) => {
    const output = formatResponse(printable, { mode, multiple: asMultiple });
    if (output.length > 0) await write(output);
  };

  return {
    async print(result, { label, rawBody } = {}) {
      const printable = toPrintableResponse(result, { label, rawBody });
      printedCount++;

      if (multiple) return emit(printable, true);
      if (printedCount === 1) {
        pending = printable;
        return;
      }
      if (pending) {
        await emit(pending, true);
        pending = null;
      }
      await emit(printable, true);
    },

    async flush() {
      if (!pending) return;
      const printable = pending;
      pending = null;
      await emit(printable, false);
    }
  };
};

/**
 * Point every console method that writes to stdout (log, info, debug, dir, table, group, count,
 * time*, ...) at stderr, so that stdout only carries printed responses. This covers the runner's
 * own output, script console output in developer mode and anything a dependency logs.
 *
 * @returns {function} restores the original console methods
 */
const redirectConsoleToStderr = (target = console, stream = process.stderr) => {
  // A Console instance carries all its methods as own, bound properties
  const stderrConsole = new Console({ stdout: stream, stderr: stream });
  const originals = [];

  for (const key of Object.keys(stderrConsole)) {
    if (typeof stderrConsole[key] !== 'function') continue;
    originals.push({ key, hadOwn: Object.prototype.hasOwnProperty.call(target, key), value: target[key] });
    target[key] = stderrConsole[key];
  }

  return () => {
    for (const { key, hadOwn, value } of originals) {
      if (hadOwn) target[key] = value;
      else delete target[key];
    }
  };
};

const COLOR_DEPTH_TO_CHALK_LEVEL = { 1: 0, 4: 1, 8: 2, 24: 3 };

/**
 * chalk picks its colour level from stdout. Once stdout is piped that turns colours off, even
 * though the coloured output now goes to stderr, so take the level from stderr instead.
 */
const matchChalkLevelToStderr = (stream = process.stderr, env = process.env) => {
  if ('FORCE_COLOR' in env) return; // chalk already honours an explicit choice
  const depth = stream.isTTY && typeof stream.getColorDepth === 'function' ? stream.getColorDepth(env) : 1;
  chalk.level = COLOR_DEPTH_TO_CHALK_LEVEL[depth] ?? 0;
};

module.exports = {
  PRINT_RESPONSE_MODES,
  toPrintableResponse,
  formatResponse,
  createResponsePrinter,
  redirectConsoleToStderr,
  matchChalkLevelToStderr
};
