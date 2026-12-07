const parser = require('../src/bruToJson');
const stringify = require('../src/jsonToBru');

describe('settings.fileContentTypeCharset', () => {
  it('parses fileContentTypeCharset: false from settings', () => {
    const input = `
meta {
  name: Upload CSV
}

put {
  url: https://example.com/upload
}

settings {
  encodeUrl: false
  timeout: 0
  fileContentTypeCharset: false
}
`;

    const output = parser(input);

    expect(output.settings).toEqual({
      encodeUrl: false,
      timeout: 0,
      fileContentTypeCharset: false
    });
  });

  it('stringifies fileContentTypeCharset only when explicitly false', () => {
    const withFalse = stringify({
      meta: { name: 'Upload CSV' },
      http: { method: 'put', url: 'https://example.com/upload' },
      settings: {
        encodeUrl: false,
        timeout: 0,
        fileContentTypeCharset: false
      }
    });

    const withTrue = stringify({
      meta: { name: 'Upload CSV' },
      http: { method: 'put', url: 'https://example.com/upload' },
      settings: {
        encodeUrl: false,
        timeout: 0,
        fileContentTypeCharset: true
      }
    });

    expect(withFalse).toContain('fileContentTypeCharset: false');
    expect(withTrue).not.toContain('fileContentTypeCharset');
  });

  it('roundtrips fileContentTypeCharset: false through bru parse/stringify', () => {
    const bru = `
meta {
  name: Roundtrip
}

put {
  url: https://example.com/upload
}

settings {
  encodeUrl: false
  timeout: 0
  fileContentTypeCharset: false
}
`;

    const parsed = parser(bru);
    const stringified = stringify({
      meta: { name: 'Roundtrip' },
      http: { method: 'put', url: 'https://example.com/upload' },
      settings: parsed.settings
    });
    const reparsed = parser(stringified);

    expect(reparsed.settings.fileContentTypeCharset).toBe(false);
  });

  it('keeps an empty fileContentTypeCharset value enabled by default', () => {
    const input = `
meta {
  name: Empty charset setting
}

put {
  url: https://example.com/upload
}

settings {
  encodeUrl: false
  timeout: 0
  fileContentTypeCharset:
}
`;

    const output = parser(input);

    expect(output.settings).toEqual({
      encodeUrl: false,
      timeout: 0
    });
  });
});
