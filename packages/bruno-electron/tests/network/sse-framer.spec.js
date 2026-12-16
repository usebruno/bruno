const { Readable } = require('stream');
const { createSseEventFramer, attachSseStreamListeners } = require('../../src/ipc/network/sse-framer');
const { buildResponseBodyFromStreamChunks } = require('../../src/ipc/network/index');

const feedChunks = (chunks) => {
  const framer = createSseEventFramer();
  const frames = [];
  for (const chunk of chunks) {
    frames.push(...framer.push(chunk));
  }
  frames.push(...framer.flush());
  return frames;
};

describe('sse-framer: createSseEventFramer', () => {
  it('reassembles a single SSE event split across multiple transport chunks', () => {
    const framer = createSseEventFramer();

    expect(framer.push(Buffer.from('data: {"text":"compl'))).toEqual([]);
    const frames = framer.push(Buffer.from('etionTokensDetails"}\n\n'));

    expect(frames).toHaveLength(1);
    expect(frames[0].type).toBe('event');
    expect(frames[0].buffer.toString('utf8')).toBe('data: {"text":"completionTokensDetails"}\n\n');
    expect(framer.flush()).toEqual([]);
  });

  it('splits multiple SSE events coalesced into a single transport chunk', () => {
    const frames = feedChunks([
      Buffer.from('data: {"seq":1}\n\ndata: {"seq":2}\n\ndata: [DONE]\n\n')
    ]);

    expect(frames.map((f) => f.type)).toEqual(['event', 'event', 'event']);
    expect(frames.map((f) => f.buffer.toString('utf8'))).toEqual([
      'data: {"seq":1}\n\n',
      'data: {"seq":2}\n\n',
      'data: [DONE]\n\n'
    ]);
  });

  it('produces identical events regardless of chunk boundaries (1-byte vs split vs coalesced)', () => {
    const payload = [
      'id: 1\nevent: message\ndata: {"part":"alpha"}\n\n',
      'id: 2\r\nevent: message\r\ndata: {"part":"beta"}\r\ndata: {"more":"gamma"}\r\n\r\n',
      'data: [DONE]\r\r'
    ].join('');
    const raw = Buffer.from(payload, 'utf8');

    const oneByteChunks = [];
    for (let i = 0; i < raw.length; i++) {
      oneByteChunks.push(raw.subarray(i, i + 1));
    }
    const arbitraryChunks = [
      raw.subarray(0, 17),
      raw.subarray(17, 45),
      raw.subarray(45, 46),
      raw.subarray(46, 90),
      raw.subarray(90)
    ];

    const fromSingle = feedChunks([raw]);
    const fromOneByte = feedChunks(oneByteChunks);
    const fromArbitrary = feedChunks(arbitraryChunks);

    const eventsOf = (frames) => frames.filter((f) => f.type === 'event').map((f) => f.buffer.toString('utf8'));
    expect(eventsOf(fromSingle)).toHaveLength(3);
    expect(eventsOf(fromOneByte)).toEqual(eventsOf(fromSingle));
    expect(eventsOf(fromArbitrary)).toEqual(eventsOf(fromSingle));
    expect(Buffer.concat(fromSingle.map((f) => f.buffer)).equals(raw)).toBe(true);
    expect(Buffer.concat(fromOneByte.map((f) => f.buffer)).equals(raw)).toBe(true);
    expect(Buffer.concat(fromArbitrary.map((f) => f.buffer)).equals(raw)).toBe(true);
  });

  it('emits CR-delimited events immediately without waiting for another byte or stream end', () => {
    const framer = createSseEventFramer();

    const first = framer.push(Buffer.from('data: a\r\r'));
    expect(first).toHaveLength(1);
    expect(first[0].type).toBe('event');
    expect(first[0].buffer.toString('utf8')).toBe('data: a\r\r');
    expect(framer.flush()).toEqual([]);

    const crlf = framer.push(Buffer.from('data: b\r\n\r'));
    expect(crlf).toHaveLength(1);
    expect(crlf[0].type).toBe('event');
    expect(crlf[0].buffer.toString('utf8')).toBe('data: b\r\n\r');

    // Optional following LF of a CRLF pair is preserved as skipped separator bytes
    expect(framer.push(Buffer.from('\n'))).toEqual([]);
    const trailing = framer.flush();
    expect(trailing).toHaveLength(1);
    expect(trailing[0].type).toBe('skipped');
    expect(trailing[0].buffer.toString('utf8')).toBe('\n');
  });

  it('handles CRLF, CR, and mixed line-ending delimiters split across chunk boundaries', () => {
    const crlfRaw = Buffer.from('data: first\r\n\r\ndata: second\r\n\r\n');
    const crlfSplit = feedChunks([
      crlfRaw.subarray(0, 14),
      crlfRaw.subarray(14, 28),
      crlfRaw.subarray(28)
    ]);
    expect(crlfSplit.filter((f) => f.type === 'event').map((f) => f.buffer.toString('utf8'))).toEqual([
      'data: first\r\n\r',
      'data: second\r\n\r'
    ]);
    expect(Buffer.concat(crlfSplit.map((f) => f.buffer)).equals(crlfRaw)).toBe(true);

    const crSplit = feedChunks([
      Buffer.from('data: one\r'),
      Buffer.from('\r'),
      Buffer.from('data: two\r\r')
    ]);
    expect(crSplit.map((f) => [f.type, f.buffer.toString('utf8')])).toEqual([
      ['event', 'data: one\r\r'],
      ['event', 'data: two\r\r']
    ]);

    const mixedRaw = Buffer.from('data: a\r\n\ndata: b\n\r\ndata: c\r\r\n');
    const mixed = feedChunks([mixedRaw]);
    expect(mixed.filter((f) => f.type === 'event').map((f) => f.buffer.toString('utf8'))).toEqual([
      'data: a\r\n\n',
      'data: b\n\r',
      'data: c\r\r'
    ]);
    expect(Buffer.concat(mixed.map((f) => f.buffer)).equals(mixedRaw)).toBe(true);
  });

  it('preserves multi-byte UTF-8 characters split across transport chunks', () => {
    const emoji = Buffer.from('🚀', 'utf8'); // 4 bytes
    const cjk = Buffer.from('你好', 'utf8'); // 6 bytes
    const frames = feedChunks([
      Buffer.concat([Buffer.from('data: '), emoji.subarray(0, 2)]),
      Buffer.concat([emoji.subarray(2), cjk.subarray(0, 4)]),
      Buffer.concat([cjk.subarray(4), Buffer.from('\n\n')])
    ]);

    expect(frames).toHaveLength(1);
    expect(frames[0].buffer.toString('utf8')).toBe('data: 🚀你好\n\n');
  });

  it('separates extra blank lines as skipped frames while preserving exact wire bytes', () => {
    const raw = Buffer.from('\r\ndata: first\n\n\n\ndata: second\n\n');
    const frames = feedChunks([raw.subarray(0, 1), raw.subarray(1, 16), raw.subarray(16)]);

    expect(frames.map((f) => [f.type, f.buffer.toString('utf8')])).toEqual([
      ['skipped', '\r\n'],
      ['event', 'data: first\n\n'],
      ['skipped', '\n\n'],
      ['event', 'data: second\n\n']
    ]);
    expect(Buffer.concat(frames.map((f) => f.buffer)).equals(raw)).toBe(true);
  });

  it('flushes a trailing unterminated event on stream end and is idempotent', () => {
    const framer = createSseEventFramer();

    expect(framer.push(Buffer.from('data: trailing without blank line\n'))).toEqual([]);
    const flushed = framer.flush();
    expect(flushed).toHaveLength(1);
    expect(flushed[0].type).toBe('event');
    expect(flushed[0].buffer.toString('utf8')).toBe('data: trailing without blank line\n');
    expect(framer.flush()).toEqual([]);
  });
});

describe('sse-framer: attachSseStreamListeners', () => {
  it('batches multiple SSE events from one chunk into a single IPC payload while preserving raw sseChunks', () => {
    const stream = new Readable({ read() {} });
    const response = { headers: { 'content-type': 'text/event-stream; charset=utf-8' }, sseChunks: [] };
    const sent = [];
    const onStreamEnd = jest.fn();

    attachSseStreamListeners({
      stream,
      response,
      collectionUid: 'col-1',
      itemUid: 'item-1',
      sendEvent: (channel, payload) => sent.push({ channel, payload }),
      isStreamActive: () => true,
      onStreamEnd
    });

    stream.emit('data', Buffer.from('data: {"tok":"compl'));
    expect(sent).toHaveLength(0);

    stream.emit('data', Buffer.from('etion"}\n\ndata: {"tok":"done"}\n\n'));
    // One IPC call for the transport chunk containing two complete framed events
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe('main:http-stream-new-data');
    expect(sent[0].payload.seq).toBe(2);
    expect(sent[0].payload.data.data).toBeNull();
    expect(sent[0].payload.data.dataBuffer.toString('utf8')).toBe('data: {"tok":"completion"}\n\ndata: {"tok":"done"}\n\n');
    expect(sent[0].payload.events).toHaveLength(2);
    expect(sent[0].payload.events[0]).toMatchObject({
      seq: 1,
      data: 'data: {"tok":"completion"}\n\n',
      byteOffset: 0,
      byteLength: Buffer.byteLength('data: {"tok":"completion"}\n\n')
    });
    expect(sent[0].payload.events[1]).toMatchObject({
      seq: 2,
      data: 'data: {"tok":"done"}\n\n',
      byteOffset: Buffer.byteLength('data: {"tok":"completion"}\n\n'),
      byteLength: Buffer.byteLength('data: {"tok":"done"}\n\n')
    });

    stream.emit('data', Buffer.from('data: trailing'));
    stream.emit('end');
    stream.emit('close');

    expect(sent).toHaveLength(3);
    expect(sent[1].channel).toBe('main:http-stream-new-data');
    expect(sent[1].payload.seq).toBe(3);
    expect(sent[1].payload.data.data).toBe('data: trailing');
    expect(sent[2].channel).toBe('main:http-stream-end');
    expect(sent[2].payload.seq).toBe(4);
    expect(onStreamEnd).toHaveBeenCalledTimes(1);

    const rebuilt = buildResponseBodyFromStreamChunks(response.sseChunks, response.headers);
    expect(rebuilt.data).toBe('data: {"tok":"completion"}\n\ndata: {"tok":"done"}\n\ndata: trailing');
  });

  it('flushes a trailing event when a stream closes without emitting end', () => {
    const stream = new Readable({ read() {} });
    const response = { headers: {}, sseChunks: [] };
    const sent = [];
    const onStreamEnd = jest.fn();

    attachSseStreamListeners({
      stream,
      response,
      collectionUid: 'col-1',
      itemUid: 'item-1',
      sendEvent: (channel, payload) => sent.push({ channel, payload }),
      isStreamActive: () => true,
      onStreamEnd
    });

    stream.emit('data', Buffer.from('data: partial'));
    stream.emit('close');

    expect(sent.map((e) => [e.channel, e.payload.seq])).toEqual([
      ['main:http-stream-new-data', 1],
      ['main:http-stream-end', 2]
    ]);
    expect(sent[0].payload.data.data).toBe('data: partial');
    expect(onStreamEnd).toHaveBeenCalledTimes(1);
  });

  it('does not emit timeline or end events once the stream is cancelled', () => {
    const stream = new Readable({ read() {} });
    const response = { headers: {}, sseChunks: [] };
    const sent = [];
    const onStreamEnd = jest.fn();
    let active = true;

    attachSseStreamListeners({
      stream,
      response,
      collectionUid: 'col-1',
      itemUid: 'item-1',
      sendEvent: (channel, payload) => sent.push({ channel, payload }),
      isStreamActive: () => active,
      onStreamEnd
    });

    stream.emit('data', Buffer.from('data: partial'));
    active = false;
    stream.emit('data', Buffer.from(' rest\n\n'));
    stream.emit('end');
    stream.emit('close');

    expect(sent).toEqual([]);
    expect(onStreamEnd).not.toHaveBeenCalled();
  });

  it('batches skipped blank separator bytes with following events in one payload without incrementing seq for skipped frames', () => {
    const stream = new Readable({ read() {} });
    const response = { headers: {}, sseChunks: [] };
    const sent = [];

    attachSseStreamListeners({
      stream,
      response,
      collectionUid: 'col-1',
      itemUid: 'item-1',
      sendEvent: (channel, payload) => sent.push({ channel, payload }),
      isStreamActive: () => true,
      onStreamEnd: jest.fn()
    });

    stream.emit('data', Buffer.from('\n\ndata: hello\n\n'));
    stream.emit('close');

    expect(sent).toHaveLength(2);
    expect(sent[0].channel).toBe('main:http-stream-new-data');
    expect(sent[0].payload.seq).toBe(1);
    expect(sent[0].payload.data.data).toBeNull();
    expect(sent[0].payload.data.dataBuffer.toString('utf8')).toBe('\n\ndata: hello\n\n');
    expect(sent[0].payload.events).toHaveLength(1);
    expect(sent[0].payload.events[0]).toMatchObject({
      seq: 1,
      data: 'data: hello\n\n',
      byteOffset: 2,
      byteLength: Buffer.byteLength('data: hello\n\n')
    });
    expect(sent[1].channel).toBe('main:http-stream-end');
    expect(sent[1].payload.seq).toBe(2);
  });
});
