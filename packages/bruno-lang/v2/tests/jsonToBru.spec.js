const stringify = require('../src/jsonToBru');
const parse = require('../src/bruToJson');

describe('jsonToBru stringify', () => {
  describe('QUERY HTTP method', () => {
    it('serializes QUERY using the generic http block', () => {
      const output = stringify({
        http: {
          method: 'query',
          url: 'https://example.com/resource'
        }
      });

      expect(output).toBe('http {\n  method: query\n  url: https://example.com/resource\n}\n');
    });

    it('round-trips a QUERY HTTP request', () => {
      const output = stringify({
        http: {
          method: 'query',
          url: 'https://example.com/resource'
        }
      });

      expect(parse(output)).toEqual({
        http: {
          method: 'query',
          url: 'https://example.com/resource'
        }
      });
    });
  });

  describe('body:ws', () => {
    it('stringifies a valid bruno request | smoke', () => {
      const input = {
        ws: {
          url: 'ws://localhost:3000',
          body: 'ws'
        },
        body: {
          mode: 'ws',
          ws: [
            {
              content: '{"foo":"bar"}',
              name: 'message 1',
              type: 'json'
            }
          ]
        },
        settings: {
          keepAliveInterval: 30,
          timeout: 250
        }
      };

      const output = stringify(input);

      // generic structure snapshot
      expect(output).toMatchInlineSnapshot(`
        "ws {
          url: ws://localhost:3000
          body: ws
        }

        body:ws {
          name: message 1
          type: json
          content: '''
            {"foo":"bar"}
          '''
        }

        settings {
          keepAliveInterval: 30
          timeout: 250
        }
        "
      `);

      // Hard check if the input settings were stored as is
      expect(output).toMatch(new RegExp(`keepAliveInterval: ${input.settings.keepAliveInterval}`));
      expect(output).toMatch(new RegExp(`timeout: ${input.settings.timeout}`));
    });

    it('serializes falsy content to an empty content block', () => {
      const input = {
        body: {
          mode: 'ws',
          ws: [
            {
              content: '',
              name: 'message 1'
            }
          ]
        }
      };

      const output = stringify(input);

      // Content block is emitted but empty (no '{}' fallback).
      expect(output).toMatch(/content: '''\s*'''/);
      expect(output).not.toContain('{}');
    });
  });

  describe('body:multipart-form file values', () => {
    it('stringifies an empty file value without a leading pipe', () => {
      const input = {
        body: {
          multipartForm: [
            {
              name: 'file',
              value: [],
              enabled: true,
              type: 'file',
              contentType: ''
            }
          ]
        }
      };

      const output = stringify(input);
      expect(output).toContain('file: @file()');
      expect(output).not.toContain('@file(|');
    });

    it('drops empty entries when stringifying multiple file paths', () => {
      const input = {
        body: {
          multipartForm: [
            {
              name: 'file',
              value: ['', '/path/to/file.csv'],
              enabled: true,
              type: 'file',
              contentType: ''
            }
          ]
        }
      };

      const output = stringify(input);
      expect(output).toContain('file: @file(/path/to/file.csv)');
      expect(output).not.toContain('@file(|');
    });
  });

  describe('multi-line values', () => {
    it('handles multi-line values in URL, headers, params, and vars', () => {
      const input = {
        meta: {
          name: 'new-line',
          type: 'http',
          seq: 1
        },
        http: {
          method: 'get',
          url: 'https://httpbin.io/anything?foo=hello\nworld',
          body: 'none',
          auth: 'oauth2'
        },
        params: [
          {
            name: 'foo',
            value: 'hello\nworld',
            enabled: true,
            type: 'query'
          }
        ],
        headers: [
          {
            name: 'test header',
            value: 't1\nt2',
            enabled: true
          }
        ],
        vars: {
          req: [
            {
              name: 'test-var',
              value: 't1\nt2',
              enabled: true
            }
          ]
        }
      };

      const output = stringify(input);

      expect(output).toMatchInlineSnapshot(`
        "meta {
          name: new-line
          type: http
          seq: 1
        }

        get {
          url: '''
            https://httpbin.io/anything?foo=hello
            world
        '''
          body: none
          auth: oauth2
        }

        params:query {
          foo: '''
            hello
            world
          '''
        }

        headers {
          "test header": '''
            t1
            t2
          '''
        }

        vars:pre-request {
          test-var: '''
            t1
            t2
          '''
        }
        "
      `);
    });
  });

  describe('description annotation', () => {
    it('emits @description with single quotes for headers, params, vars, and assertions when present in JSON', () => {
      const input = {
        meta: { name: 'desc-test', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Custom', value: 'val', enabled: true, description: 'Custom header note' }
        ],
        params: [
          { name: 'q', value: 'search', enabled: true, type: 'query', description: 'Query param hint' }
        ],
        vars: {
          req: [
            { name: 'apiKey', value: 'key123', enabled: true, description: 'Pre-request API key' }
          ]
        },
        assertions: [
          { name: 'res.status', value: 'eq 200', enabled: true, description: 'Expect OK' }
        ]
      };

      const output = stringify(input);

      expect(output).toMatch(/@description\('Custom header note'\)\n  X-Custom: val/);
      expect(output).toMatch(/@description\('Query param hint'\)\n  q: search/);
      expect(output).toMatch(/@description\('Pre-request API key'\)\n  apiKey: key123/);
      expect(output).toMatch(/@description\('Expect OK'\)\n  res\.status: eq 200/);
    });

    it('emits triple-quoted description with literal newlines when description is multiline', () => {
      const input = {
        meta: { name: 'ml', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'Line one\nLine two' }
        ]
      };

      const output = stringify(input);

      expect(output).toContain('@description(\'\'\'\n    Line one\n    Line two\n  \'\'\')\n  X-Note: v');
    });

    it('emits double-quoted description when description contains triple quote', () => {
      const input = {
        meta: { name: 'tq', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Desc', value: 'v', enabled: true, description: 'Say \'\'\'triple\'\'\'' }
        ]
      };

      const output = stringify(input);

      expect(output).toMatch(/@description\("Say '''triple'''"\)/);
    });

    it('emits single-quoted description when value contains double quotes', () => {
      const input = {
        meta: { name: 'esc', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Desc', value: 'v', enabled: true, description: 'Say "hello"' }
        ]
      };

      const output = stringify(input);
      expect(output).toMatch(/@description\('Say "hello"'\)/);
    });

    it('emits triple-quoted description with emoji', () => {
      const input = {
        meta: { name: 'emoji', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'Authorization', value: 'Bearer xxx', enabled: true, description: 'Auth token 🔑' },
          { name: 'X-Region', value: 'us-east', enabled: true, description: 'Region 🌍 selector' }
        ]
      };

      const output = stringify(input);
      expect(output).toMatch(/@description\('Auth token 🔑'\)/);
      expect(output).toMatch(/@description\('Region 🌍 selector'\)/);
    });

    it('emits multiline triple-quoted description with emoji', () => {
      const input = {
        meta: { name: 'emoji-ml', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Launch', value: 'val', enabled: true, description: 'Launch 🚀\nSecond line' }
        ]
      };

      const output = stringify(input);
      expect(output).toContain('@description(\'\'\'\n    Launch 🚀\n    Second line\n  \'\'\')\n  X-Launch: val');
    });

    it('emits multiline triple-quoted description with \\n (LF)', () => {
      const input = {
        meta: { name: 'lf', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'First\nSecond\nThird' }
        ]
      };

      const output = stringify(input);
      expect(output).toContain('@description(\'\'\'\n    First\n    Second\n    Third\n  \'\'\')\n  X-Note: v');
    });

    it('emits multiline triple-quoted description with \\r\\n (CRLF) normalized to LF', () => {
      const input = {
        meta: { name: 'crlf', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'Line one\r\nLine two' }
        ]
      };

      const output = stringify(input);
      // indentString splits on \r\n|\r|\n and rejoins with \n, normalizing Windows CRLF to LF
      expect(output).toContain('@description(\'\'\'\n    Line one\n    Line two\n  \'\'\')\n  X-Note: v');
    });

    it('emits multiline triple-quoted description with multiple \\r\\n lines normalized to LF', () => {
      const input = {
        meta: { name: 'crlf-multi', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'Line one\r\nLine two\r\nLine three' }
        ]
      };

      const output = stringify(input);
      expect(output).toContain('@description(\'\'\'\n    Line one\n    Line two\n    Line three\n  \'\'\')\n  X-Note: v');
    });

    it('emits single line single-quoted description when single lined', () => {
      const input = {
        meta: { name: 'single-line-single-quoted', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'Line one' }
        ]
      };

      const output = stringify(input);
      expect(output).toContain('@description(\'Line one\'');
    });

    it('emits multiline triple-quoted description when multi line description', () => {
      const input = {
        meta: { name: 'multi-line-triple-quoted', type: 'http', seq: 1 },
        http: { method: 'get', url: 'https://example.com', body: 'none' },
        headers: [
          { name: 'X-Note', value: 'v', enabled: true, description: 'Line one\nLine two\nLine three' }
        ]
      };

      const output = stringify(input);
      expect(output).toContain('@description(\'\'\'\n    Line one\n    Line two\n    Line three\n  \'\'\')\n  X-Note: v');
    });
  });

  describe('vars:pre-request dataType decorators', () => {
    const baseMeta = { name: 'test', type: 'http', seq: 1 };
    const baseHttp = { method: 'get', url: 'http://localhost' };

    it('emits dataType decorators for typed variables', () => {
      const output = stringify({
        meta: baseMeta,
        http: baseHttp,
        vars: {
          req: [
            { name: 'apiKey', value: 'abc', enabled: true, local: false },
            { name: 'port', value: 3000, enabled: true, local: false, dataType: 'number' },
            { name: 'flag', value: true, enabled: true, local: false, dataType: 'boolean' }
          ]
        }
      });

      expect(output).toContain('apiKey: abc');
      expect(output).toContain('@number\n  port: 3000');
      expect(output).toContain('@boolean\n  flag: true');
    });

    it('serializes @object values as multiline JSON', () => {
      const output = stringify({
        meta: baseMeta,
        http: baseHttp,
        vars: {
          req: [
            { name: 'config', value: { a: 1, b: 'x' }, enabled: true, local: false, dataType: 'object' }
          ]
        }
      });

      expect(output).toContain('@object');
      expect(output).toContain('"a": 1');
      expect(output).toContain('"b": "x"');
    });

    it('preserves local, disabled and disabled+local prefixes alongside dataType', () => {
      const output = stringify({
        meta: baseMeta,
        http: baseHttp,
        vars: {
          req: [
            { name: 'a', value: 1, enabled: true, local: true, dataType: 'number' },
            { name: 'b', value: 2, enabled: false, local: false, dataType: 'number' },
            { name: 'c', value: 3, enabled: false, local: true, dataType: 'number' }
          ]
        }
      });

      expect(output).toContain('@number\n  @a: 1');
      expect(output).toContain('@number\n  ~b: 2');
      expect(output).toContain('@number\n  ~@c: 3');
    });

    it('does not emit a dataType decorator for the string default', () => {
      const output = stringify({
        meta: baseMeta,
        http: baseHttp,
        vars: {
          req: [
            { name: 'apiKey', value: 'abc', enabled: true, local: false, dataType: 'string' }
          ]
        }
      });

      expect(output).not.toContain('@string');
      expect(output).toContain('apiKey: abc');
    });

    it('drops a stale dataType annotation in favour of the dataType field', () => {
      const output = stringify({
        meta: baseMeta,
        http: baseHttp,
        vars: {
          req: [
            {
              name: 'port',
              value: 3000,
              enabled: true,
              local: false,
              annotations: [{ name: 'string' }, { name: 'description', value: 'service port' }],
              dataType: 'number'
            }
          ]
        }
      });

      expect(output).toContain('@number');
      expect(output).not.toContain('@string');
      expect(output).toContain('@description(\'service port\')');
    });
  });

  describe('script:grpc blocks', () => {
    it('emits the grpc hook blocks after pre-request and post-response', () => {
      const output = stringify({
        script: {
          req: 'req.setHeader(\'Content-Type\', \'application/json\');',
          res: 'expect(res.status).to.equal(200);',
          beforeCallStart: 'req.setMetadata(\'authorization\', \'Bearer token\');',
          beforeMessageSend: 'bru.setVar(\'sent\', bru.grpc.request.message.timestamp);',
          afterMessageReceive: 'expect(bru.grpc.response.message.data).to.be.an(\'object\');',
          afterCallEnd: 'expect(res.getStatusCode()).to.equal(0);'
        }
      });

      expect(output).toBe(`script:pre-request {
  req.setHeader('Content-Type', 'application/json');
}

script:post-response {
  expect(res.status).to.equal(200);
}

script:grpc:before-call-start {
  req.setMetadata('authorization', 'Bearer token');
}

script:grpc:before-message-send {
  bru.setVar('sent', bru.grpc.request.message.timestamp);
}

script:grpc:after-message-receive {
  expect(bru.grpc.response.message.data).to.be.an('object');
}

script:grpc:after-call-end {
  expect(res.getStatusCode()).to.equal(0);
}
`);
    });

    it('indents multiline grpc hook bodies', () => {
      const output = stringify({
        script: {
          afterCallEnd: 'if (res.getStatusCode() === 0) {\n  bru.setVar(\'ok\', true);\n}'
        }
      });

      expect(output).toBe(`script:grpc:after-call-end {
  if (res.getStatusCode() === 0) {
    bru.setVar('ok', true);
  }
}
`);
    });
  });
});

describe('jsonToBru stringify: multipart contentType', () => {
  const parser = require('../src/bruToJson');

  it('round-trips @contentType on text and file entries and keeps empty contentType empty', () => {
    const input = {
      body: {
        mode: 'multipartForm',
        multipartForm: [
          { name: 'metadata', value: '{"tag":"v1"}', enabled: true, type: 'text', contentType: 'application/json' },
          { name: 'plain', value: 'hello', enabled: true, type: 'text', contentType: '' },
          { name: 'avatar', value: ['/tmp/me.png'], enabled: false, type: 'file', contentType: 'image/png' }
        ]
      }
    };

    const output = stringify(input);
    expect(output).toContain('@contentType(application/json)');
    expect(output).toContain('@contentType(image/png)');
    expect(output).not.toContain('@contentType()');

    const parsed = parser(output);
    expect(parsed.body.multipartForm).toEqual([
      { name: 'metadata', value: '{"tag":"v1"}', enabled: true, type: 'text', contentType: 'application/json' },
      { name: 'plain', value: 'hello', enabled: true, type: 'text', contentType: '' },
      { name: 'avatar', value: ['/tmp/me.png'], enabled: false, type: 'file', contentType: 'image/png' }
    ]);
  });
});
