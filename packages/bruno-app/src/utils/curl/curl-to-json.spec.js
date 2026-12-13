const { describe, it, expect } = require('@jest/globals');

import curlToJson from './curl-to-json';

describe('curlToJson', () => {
  it('preserves a fragment after an empty query', () => {
    expect(curlToJson("curl 'https://{{host}}/x?#f'").url).toBe('https://{{host}}/x#f');
  });

  it('preserves query separators inside a prompt', () => {
    expect(curlToJson("curl 'https://{{host}}/x?k={{?A&&B}}&x=1'").url).toBe('https://{{host}}/x?k={{?A&&B}}&x=1');
  });

  it.each(['https://{{host}}', 'https://example.com'])('keeps the query before the fragment for %s', (origin) => {
    const result = curlToJson(`curl -G '${origin}/x#details' -d 'q=bruno'`);
    expect(result.url).toBe(`${origin}/x?q=bruno#details`);
  });

  it('should return a parse a simple curl command', () => {
    const curlCommand = 'curl https://www.usebruno.com';
    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com',
      raw_url: 'https://www.usebruno.com',
      method: 'get'
    });
  });

  it('should return a parse a curl command with headers', () => {
    const curlCommand = `curl https://www.usebruno.com
    -H 'Accept: application/json, text/plain, */*'
    -H 'Accept-Language: en-US,en;q=0.9,hi;q=0.8'
    `;

    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com',
      raw_url: 'https://www.usebruno.com',
      method: 'get',
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8'
      }
    });
  });

  it('should return a parse a curl with a post body', () => {
    const curlCommand = `curl 'https://www.usebruno.com'
    -H 'Accept: application/json, text/plain, */*'
    -H 'Accept-Language: en-US,en;q=0.9,hi;q=0.8'
    -H 'Content-Type: application/json;charset=utf-8'
    -H 'Origin: https://www.usebruno.com'
    -H 'Referer: https://www.usebruno.com/'
    --data-raw '{"email":"test@usebruno.com","password":"test"}'
    `;

    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com',
      raw_url: 'https://www.usebruno.com',
      method: 'post',
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8',
        'Content-Type': 'application/json;charset=utf-8',
        'Origin': 'https://www.usebruno.com',
        'Referer': 'https://www.usebruno.com/'
      },
      data: '{"email":"test@usebruno.com","password":"test"}'
    });
  });

  it('should accept escaped curl string', () => {
    const curlCommand = `curl https://www.usebruno.com
    -H $'cookie: val_1=\\'\\'; val_2=\\^373:0\\^373:0; val_3=\u0068\u0065\u006C\u006C\u006F'
    `;
    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com',
      raw_url: 'https://www.usebruno.com',
      method: 'get',
      headers: {
        cookie: 'val_1=\'\'; val_2=\\^373:0\\^373:0; val_3=hello'
      }
    });
  });

  it('should return and parse a simple curl command with a trailing slash', () => {
    const curlCommand = 'curl https://www.usebruno.com/';
    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com/',
      raw_url: 'https://www.usebruno.com/',
      method: 'get'
    });
  });

  it('should return a parse a curl with a post body with binary file type', () => {
    const curlCommand = `curl 'https://www.usebruno.com'
    -H 'Accept: application/json, text/plain, */*'
    -H 'Accept-Language: en-US,en;q=0.9,hi;q=0.8'
    -H 'Content-Type: application/json;charset=utf-8'
    -H 'Origin: https://www.usebruno.com'
    -H 'Referer: https://www.usebruno.com/'
    --data-binary '@/path/to/file'
    `;

    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://www.usebruno.com',
      raw_url: 'https://www.usebruno.com',
      method: 'post',
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8',
        'Content-Type': 'application/json;charset=utf-8',
        'Origin': 'https://www.usebruno.com',
        'Referer': 'https://www.usebruno.com/'
      },
      isDataBinary: true,
      data: [
        {
          filePath: '/path/to/file',
          contentType: 'application/json;charset=utf-8',
          selected: true
        }
      ]
    });
  });

  it('should parse custom json content-types', () => {
    const curlCommand = `curl 'https://api.example.com/test'
    -H 'content-type: application/x.custom+json;version=1'
    --data-raw '{"test":"data"}'
    `;

    const result = curlToJson(curlCommand);

    expect(result).toEqual({
      url: 'https://api.example.com/test',
      raw_url: 'https://api.example.com/test',
      method: 'post',
      headers: {
        'content-type': 'application/x.custom+json;version=1'
      },
      data: '{"test":"data"}'
    });
  });

  it('should parse vendor tree json content-types', () => {
    const curlCommand = `curl --request POST \\
      --url https://api.example.com/orders/42/preferences \\
      --header 'accept: */*' \\
      --header 'content-type: application/vnd.vendor+json' \\
      --data '{\\n  "data": {\\n    "type": "order-preferences",\\n    "attributes": {\\n      "notes": "Leave at door",\\n      "priority": true\\n    }\\n  }\\n}'`;

    const result = curlToJson(curlCommand);
    expect(result.data).toContain('"type": "order-preferences"');
    expect(result.data).toContain('"notes": "Leave at door"');
    expect(result.data).toContain('"priority": true');
    expect(result.headers['content-type']).toBe('application/vnd.vendor+json');
  });
});
