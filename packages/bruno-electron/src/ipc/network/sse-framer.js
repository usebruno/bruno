const { parseDataFromResponse } = require('../../utils/common');

const CR = 0x0d;
const LF = 0x0a;

const STATE_SKIPPING = 0;
const STATE_IN_LINE = 1;
const STATE_AFTER_FIRST_CR = 2;
const STATE_AFTER_FIRST_EOL = 3;
const STATE_AFTER_SECOND_CR = 4;

/**
 * Byte-level Server-Sent Events (WHATWG HTML §9.2.6) event-boundary framer.
 *
 * Operates on raw Buffers so multi-byte UTF-8 sequences and CRLF/CR/LF
 * delimiters split across arbitrary transport chunks are never corrupted.
 * Returns ordered `{ type: 'event' | 'skipped', buffer: Buffer }` frames whose
 * concatenated buffers match the original wire bytes exactly.
 */
const createSseEventFramer = () => {
  let state = STATE_SKIPPING;
  let pendingChunks = [];

  const takePending = (buf, start, end) => {
    if (pendingChunks.length === 0) {
      return Buffer.from(buf.subarray(start, end));
    }
    if (end > start) {
      pendingChunks.push(buf.subarray(start, end));
    }
    const combined = Buffer.concat(pendingChunks);
    pendingChunks = [];
    return combined;
  };

  const push = (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (buf.length === 0) {
      return [];
    }

    const frames = [];
    let segmentStart = 0;

    for (let i = 0; i < buf.length; i++) {
      const byte = buf[i];

      if (state === STATE_SKIPPING) {
        if (byte === CR || byte === LF) {
          continue;
        }
        if (pendingChunks.length > 0 || i > segmentStart) {
          frames.push({ type: 'skipped', buffer: takePending(buf, segmentStart, i) });
        }
        segmentStart = i;
        state = STATE_IN_LINE;
      } else if (state === STATE_IN_LINE) {
        if (byte === CR) {
          state = STATE_AFTER_FIRST_CR;
        } else if (byte === LF) {
          state = STATE_AFTER_FIRST_EOL;
        }
      } else if (state === STATE_AFTER_FIRST_CR) {
        if (byte === LF) {
          state = STATE_AFTER_FIRST_EOL;
        } else if (byte === CR) {
          state = STATE_AFTER_SECOND_CR;
        } else {
          state = STATE_IN_LINE;
        }
      } else if (state === STATE_AFTER_FIRST_EOL) {
        if (byte === LF) {
          frames.push({ type: 'event', buffer: takePending(buf, segmentStart, i + 1) });
          segmentStart = i + 1;
          state = STATE_SKIPPING;
        } else if (byte === CR) {
          state = STATE_AFTER_SECOND_CR;
        } else {
          state = STATE_IN_LINE;
        }
      } else if (state === STATE_AFTER_SECOND_CR) {
        if (byte === LF) {
          frames.push({ type: 'event', buffer: takePending(buf, segmentStart, i + 1) });
          segmentStart = i + 1;
          state = STATE_SKIPPING;
        } else {
          frames.push({ type: 'event', buffer: takePending(buf, segmentStart, i) });
          segmentStart = i;
          state = byte === CR ? STATE_SKIPPING : STATE_IN_LINE;
        }
      }
    }

    if (segmentStart < buf.length) {
      pendingChunks.push(Buffer.from(buf.subarray(segmentStart)));
    }

    return frames;
  };

  const flush = () => {
    if (pendingChunks.length === 0) {
      return [];
    }
    const buffer = pendingChunks.length === 1 ? pendingChunks[0] : Buffer.concat(pendingChunks);
    const type = state === STATE_SKIPPING ? 'skipped' : 'event';
    pendingChunks = [];
    state = STATE_SKIPPING;
    return [{ type, buffer }];
  };

  return { push, flush };
};

const attachSseStreamListeners = ({
  stream,
  response,
  collectionUid,
  itemUid,
  sendEvent,
  isStreamActive,
  onStreamEnd
}) => {
  const framer = createSseEventFramer();
  const headers = response.headers || {};
  let seq = 0;
  let finalized = false;

  const emitFrames = (frames) => {
    for (const frame of frames) {
      if (!isStreamActive()) {
        return;
      }

      if (frame.type === 'skipped') {
        sendEvent('main:http-stream-new-data', {
          collectionUid,
          itemUid,
          seq,
          timestamp: Date.now(),
          data: { data: null, dataBuffer: frame.buffer }
        });
        continue;
      }

      seq += 1;
      const parsed = parseDataFromResponse({ data: frame.buffer, headers });
      sendEvent('main:http-stream-new-data', {
        collectionUid,
        itemUid,
        seq,
        timestamp: Date.now(),
        data: parsed
      });
    }
  };

  stream.on('data', (newData) => {
    const chunk = Buffer.isBuffer(newData) ? newData : Buffer.from(newData);
    // Collect the raw chunk so runRequest can rebuild the full body on stream close.
    response.sseChunks?.push(chunk);

    if (!isStreamActive()) {
      return;
    }

    emitFrames(framer.push(chunk));
  });

  stream.on('end', () => {
    emitFrames(framer.flush());
  });

  stream.on('close', () => {
    if (finalized) {
      return;
    }
    finalized = true;

    if (!isStreamActive()) {
      return;
    }

    emitFrames(framer.flush());

    sendEvent('main:http-stream-end', {
      collectionUid,
      itemUid,
      seq: seq + 1,
      timestamp: Date.now()
    });

    onStreamEnd?.();
  });
};

module.exports = {
  createSseEventFramer,
  attachSseStreamListeners
};
