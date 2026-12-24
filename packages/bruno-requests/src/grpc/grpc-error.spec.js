const { serializeGrpcError } = require('./grpc-error');

describe('serializeGrpcError', () => {
  it('keeps the code, details and message of a grpc-js service error', () => {
    const error = Object.assign(new Error('14 UNAVAILABLE: No connection established'), {
      code: 14,
      details: 'No connection established'
    });

    expect(serializeGrpcError(error)).toStrictEqual({
      code: 14,
      details: 'No connection established',
      message: '14 UNAVAILABLE: No connection established'
    });
  });

  it('spells every field out as own enumerable data, the only kind an IPC payload carries', () => {
    const error = Object.assign(new Error('14 UNAVAILABLE: boom'), { code: 14, details: 'boom' });

    // The Error keeps its message out of that set, which is how a failure reaches the renderer
    // with nothing left to read
    expect(Object.keys(error)).toStrictEqual(['code', 'details']);
    expect(Object.keys(serializeGrpcError(error)).sort()).toStrictEqual(['code', 'details', 'message']);
  });

  it('reads the status out of the message when a wrapper kept nothing else', () => {
    // What the reflection client throws: `new ReflectionRequestException(serviceError)`, which
    // stringifies the service error into the message and drops its code and details
    const error = new Error('Error: 14 UNAVAILABLE: No connection established. Last error: ECONNREFUSED');

    expect(serializeGrpcError(error)).toStrictEqual({
      code: 14,
      details: 'Error: 14 UNAVAILABLE: No connection established. Last error: ECONNREFUSED',
      message: 'Error: 14 UNAVAILABLE: No connection established. Last error: ECONNREFUSED'
    });
  });

  it('falls back to UNKNOWN when the number and the status name disagree', () => {
    expect(serializeGrpcError(new Error('got 14 NOT_FOUND responses')).code).toBe(2);
    expect(serializeGrpcError(new Error('something went wrong')).code).toBe(2);
  });

  it('accepts a plain string', () => {
    expect(serializeGrpcError('5 NOT_FOUND: no such method')).toStrictEqual({
      code: 5,
      details: '5 NOT_FOUND: no such method',
      message: '5 NOT_FOUND: no such method'
    });
  });

  it('flattens metadata into name/value pairs', () => {
    const error = Object.assign(new Error('13 INTERNAL: boom'), {
      code: 13,
      details: 'boom',
      metadata: { getMap: () => ({ 'x-trace': 'abc', 'x-retry': ['1', '2'] }) }
    });

    expect(serializeGrpcError(error).metadata).toStrictEqual([
      { name: 'x-trace', value: 'abc' },
      { name: 'x-retry', value: '1, 2' }
    ]);
  });

  it('reports an OK code rather than reading it as missing', () => {
    expect(serializeGrpcError({ code: 0, details: 'fine' }).code).toBe(0);
  });

  it('returns null when there is no error', () => {
    expect(serializeGrpcError(null)).toBeNull();
    expect(serializeGrpcError(undefined)).toBeNull();
  });

  it('leaves the message empty when the error carries no text', () => {
    expect(serializeGrpcError({})).toStrictEqual({ code: 2, details: '', message: '' });
  });
});
