import {
  truncateBodyText,
  normalizeRequestBody,
  normalizeResponseBody,
  hasSensitiveValues,
  tokenizeJson,
  buildSnapshotFilename,
  buildRequestSnapshot,
  MAX_BODY_CHARS,
  MAX_BODY_LINES
} from './snapshot';

const makeItem = (overrides = {}) => ({
  request: { method: 'GET', url: '{{baseUrl}}/templated' },
  requestSent: {
    method: 'post',
    url: 'https://api.example.com/gofood/v2/menu_groups/abc/menu_items/xyz',
    data: { name: 'Nasi Goreng Special 2', price: 10000 }
  },
  response: {
    status: 200,
    statusText: 'OK',
    duration: 540,
    size: 356,
    data: { common_id: '8bd22e50', active: true, image: '' },
    dataBuffer: Buffer.from('{"common_id":"8bd22e50"}').toString('base64'),
    headers: { 'content-type': 'application/json' }
  },
  ...overrides
});

describe('buildRequestSnapshot', () => {
  it('prefers requestSent method and resolved url over templated request', () => {
    const snapshot = buildRequestSnapshot(makeItem());

    expect(snapshot.method).toBe('POST');
    expect(snapshot.url).toBe('https://api.example.com/gofood/v2/menu_groups/abc/menu_items/xyz');
    expect(snapshot.status).toBe(200);
    expect(snapshot.statusText).toBe('OK');
    expect(snapshot.durationLabel).toBeTruthy();
    expect(snapshot.sizeLabel).toBeTruthy();
  });

  it('falls back to status phrase map when statusText is missing', () => {
    const item = makeItem();
    item.response = { ...item.response, status: 201, statusText: undefined };
    expect(buildRequestSnapshot(item).statusText).toBe('Created');
  });

  it('marks bodies with sensitive keys', () => {
    const item = makeItem({ requestSent: { method: 'POST', url: 'https://x.test/login', data: { password: 'hunter2' } } });
    expect(buildRequestSnapshot(item).hasSensitiveValues).toBe(true);
  });
});

describe('normalizeRequestBody', () => {
  it('returns null when there is no sent body', () => {
    expect(normalizeRequestBody({ requestSent: { data: null } })).toBeNull();
    expect(normalizeRequestBody({ requestSent: { data: undefined } })).toBeNull();
    expect(normalizeRequestBody({ requestSent: { data: '' } })).toBeNull();
    expect(normalizeRequestBody({})).toBeNull();
  });

  it('pretty prints object bodies as JSON', () => {
    const body = normalizeRequestBody({ requestSent: { data: { a: 1 } } });
    expect(body.isJson).toBe(true);
    expect(body.text).toBe('{\n  "a": 1\n}');
  });

  it('pretty prints compact JSON string bodies', () => {
    const body = normalizeRequestBody({ requestSent: { data: '{"a":1}' } });
    expect(body.isJson).toBe(true);
    expect(body.text).toBe('{\n  "a": 1\n}');
  });

  it('keeps plain text bodies as-is', () => {
    const body = normalizeRequestBody({ requestSent: { data: 'hello=world' } });
    expect(body.isJson).toBe(false);
    expect(body.text).toBe('hello=world');
  });

  it('shows a byte placeholder for buffer-like bodies', () => {
    const body = normalizeRequestBody({ requestSent: { data: { type: 'Buffer', data: [1, 2, 3] } } });
    expect(body.placeholder).toBe(true);
    expect(body.text).toContain('3 bytes');
  });
});

describe('normalizeResponseBody', () => {
  it('pretty prints object responses as JSON', () => {
    const body = normalizeResponseBody({ response: { data: { ok: true } } });
    expect(body.isJson).toBe(true);
    expect(body.text).toBe('{\n  "ok": true\n}');
  });

  it('pretty prints JSON string responses', () => {
    const body = normalizeResponseBody({ response: { data: '[1,2]' } });
    expect(body.isJson).toBe(true);
    expect(body.text).toBe('[\n  1,\n  2\n]');
  });

  it('keeps plain text responses as-is', () => {
    const body = normalizeResponseBody({ response: { data: 'plain text', headers: { 'content-type': 'text/plain' } } });
    expect(body.isJson).toBe(false);
    expect(body.text).toBe('plain text');
  });

  it('uses (empty) placeholder for empty responses', () => {
    expect(normalizeResponseBody({ response: { data: '' } }).text).toBe('(empty)');
    expect(normalizeResponseBody({ response: {} }).text).toBe('(empty)');
  });

  it('uses (no response body) placeholder for network errors without data', () => {
    const body = normalizeResponseBody({ response: { error: 'ECONNREFUSED' } });
    expect(body.placeholder).toBe(true);
    expect(body.text).toBe('(no response body)');
  });

  it('uses a binary placeholder for non-textual content types', () => {
    const body = normalizeResponseBody({
      response: {
        data: '\u0000\u0001',
        dataBuffer: Buffer.from([0, 1, 2]).toString('base64'),
        size: 3,
        headers: { 'content-type': 'application/octet-stream' }
      }
    });
    expect(body.placeholder).toBe(true);
    expect(body.text).toContain('binary content');
    expect(body.text).toContain('3 bytes');
  });
});

describe('truncateBodyText', () => {
  it('leaves short text untouched', () => {
    const result = truncateBodyText('short body');
    expect(result).toEqual({ text: 'short body', truncated: false, remainingChars: 0 });
  });

  it('truncates by line count', () => {
    const text = Array.from({ length: MAX_BODY_LINES + 50 }, (_, i) => `line ${i}`).join('\n');
    const result = truncateBodyText(text);
    expect(result.truncated).toBe(true);
    expect(result.text.split('\n')).toHaveLength(MAX_BODY_LINES);
    expect(result.remainingChars).toBe(text.length - result.text.length);
    expect(result.remainingChars).toBeGreaterThan(0);
  });

  it('truncates by char count', () => {
    const text = 'x'.repeat(MAX_BODY_CHARS + 500);
    const result = truncateBodyText(text);
    expect(result.truncated).toBe(true);
    expect(result.text).toHaveLength(MAX_BODY_CHARS);
    expect(result.remainingChars).toBe(500);
  });
});

describe('hasSensitiveValues', () => {
  it('detects sensitive query param keys', () => {
    expect(hasSensitiveValues({ url: 'https://x.test/a?api_key=abc' })).toBe(true);
    expect(hasSensitiveValues({ url: 'https://x.test/a?access_token=abc' })).toBe(true);
    expect(hasSensitiveValues({ url: 'https://x.test/a#access_token=abc' })).toBe(true);
  });

  it('detects sensitive JSON body keys', () => {
    expect(hasSensitiveValues({ responseBodyText: '{"password":"hunter2"}' })).toBe(true);
    expect(hasSensitiveValues({ requestBodyText: '{\n  "client_secret": "shh"\n}' })).toBe(true);
  });

  it('detects sensitive form-style body keys', () => {
    expect(hasSensitiveValues({ requestBodyText: 'token=abc123' })).toBe(true);
  });

  it('returns false for clean inputs', () => {
    expect(hasSensitiveValues({
      url: 'https://x.test/gofood/v2/menu_items/xyz',
      requestBodyText: '{"name":"Nasi Goreng"}',
      responseBodyText: '{"price":10000}'
    })).toBe(false);
  });
});

describe('tokenizeJson', () => {
  it('classifies keys, strings, numbers, booleans and null, preserving all text', () => {
    const text = '{"a": 1, "b": "x\\"y", "c": true, "d": null, "e": -1.5e3}';
    const tokens = tokenizeJson(text);

    expect(tokens.map((t) => t.text).join('')).toBe(text);
    expect(tokens.find((t) => t.text === '"a"').type).toBe('key');
    expect(tokens.find((t) => t.text === '"x\\"y"').type).toBe('string');
    expect(tokens.find((t) => t.text === '1').type).toBe('number');
    expect(tokens.find((t) => t.text === '-1.5e3').type).toBe('number');
    expect(tokens.find((t) => t.text === 'true').type).toBe('boolean');
    expect(tokens.find((t) => t.text === 'null').type).toBe('null');
    expect(tokens.some((t) => t.type === 'plain')).toBe(true);
  });
});

describe('buildSnapshotFilename', () => {
  it('builds timestamped filename from method and status', () => {
    expect(buildSnapshotFilename({ method: 'POST', status: 201 }, new Date(2026, 11, 14, 13, 45, 9)))
      .toBe('bruno-snapshot-post-201-20261214-134509.png');
  });

  it('uses error segment when status is missing', () => {
    expect(buildSnapshotFilename({ method: 'GET', status: null }, new Date(2026, 11, 14, 13, 45, 9)))
      .toContain('-error-');
  });

  it('sanitizes unsafe method characters', () => {
    const name = buildSnapshotFilename({ method: 'GE/T', status: 200 }, new Date(2026, 11, 14, 13, 45, 9));
    expect(name).not.toContain('/');
    expect(name.startsWith('bruno-snapshot-get-200-')).toBe(true);
  });
});
