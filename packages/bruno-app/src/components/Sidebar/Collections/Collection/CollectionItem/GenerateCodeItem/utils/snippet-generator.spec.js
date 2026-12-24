// Helper: reconstruct the URL HTTPSnippet would render from buildHar's HAR.
// buildHar strips the URL's query (the bracket-key phantom-duplicate fix), so
// the visible URL is `har.url` + `har.queryString` re-encoded by encodeURIComponent.
const reconstructUrlForMock = (harRequest) => {
  const baseUrl = harRequest?.url || 'http://example.com';
  const queryString = harRequest?.queryString || [];
  if (!queryString.length) return baseUrl;
  const search = queryString
    .map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(p.value ?? '')}`)
    .join('&');
  return `${baseUrl}?${search}`;
};

jest.mock('httpsnippet', () => {
  return {
    HTTPSnippet: jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn(() => {
        const method = harRequest?.method || 'GET';
        const url = reconstructUrlForMock(harRequest);
        const hasBody = harRequest?.postData?.text;

        if (method === 'POST' && hasBody) {
          return `curl -X POST ${url} -H "Content-Type: application/json" -d '${hasBody}'`;
        }
        return `curl -X ${method} ${url}`;
      })
    }))
  };
});

jest.mock('utils/collections/index', () => {
  const actual = jest.requireActual('utils/collections/index');

  return {
    ...actual,
    getAllVariables: jest.fn((collection) => ({
      ...collection?.globalEnvironmentVariables,
      ...collection?.runtimeVariables,
      ...collection?.processEnvVariables,
      baseUrl: 'https://api.example.com',
      apiKey: 'secret-key-123',
      userId: '12345',
      user: 'admin',
      pass: 'secret123'
    })),
    getTreePathFromCollectionToItem: jest.fn(() => [])
  };
});

import { generateSnippet } from './snippet-generator';

describe('Snippet Generator - Simple Tests', () => {
  // Simple test request - easy to understand
  const testRequest = {
    uid: 'test-request-123',
    name: 'test api call',
    type: 'http-request',
    request: {
      method: 'POST',
      url: 'https://api.example.com/{{endpoint}}',
      headers: [
        { uid: 'h1', name: 'Authorization', value: 'Bearer {{apiToken}}', enabled: true },
        { uid: 'h2', name: 'Content-Type', value: 'application/json', enabled: true },
        { uid: 'h3', name: 'X-Custom', value: '{{customValue}}', enabled: true }
      ],
      body: {
        mode: 'json',
        json: '{"message": "{{greeting}}", "count": {{number}}}'
      },
      auth: { mode: 'none' },
      assertions: [],
      tests: '',
      docs: '',
      params: [],
      vars: { req: [] }
    }
  };

  const testCollection = {
    root: {
      request: {
        auth: { mode: 'none' },
        headers: []
      }
    },
    globalEnvironmentVariables: {
      endpoint: 'data',
      apiToken: 'token123',
      customValue: 'test-value',
      greeting: 'Hello World',
      number: 42
    },
    runtimeVariables: {},
    processEnvVariables: {}
  };

  const curlLanguage = { target: 'shell', client: 'curl' };

  beforeEach(() => {
    jest.clearAllMocks();
    require('httpsnippet').HTTPSnippet = jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn(() => {
        const method = harRequest?.method || 'GET';
        const url = reconstructUrlForMock(harRequest);
        const hasBody = harRequest?.postData?.text;

        if (method === 'POST' && hasBody) {
          return `curl -X POST ${url} -H "Content-Type: application/json" -d '${hasBody}'`;
        }
        return `curl -X ${method} ${url}`;
      })
    }));
  });

  it('should generate curl for POST request with JSON body', async () => {
    const result = await generateSnippet({
      language: curlLanguage,
      item: testRequest,
      collection: testCollection,
      shouldInterpolate: false
    });

    expect(result).toBe('curl -X POST https://api.example.com/{{endpoint}} -H "Content-Type: application/json" -d \'{"message": "{{greeting}}", "count": {{number}}}\'');
  });

  it('should interpolate variables when enabled', async () => {
    const result = await generateSnippet({
      language: curlLanguage,
      item: testRequest,
      collection: testCollection,
      shouldInterpolate: true
    });

    const expectedBody = `{
  "message": "Hello World",
  "count": 42
}`;
    expect(result).toBe(`curl -X POST https://api.example.com/data -H "Content-Type: application/json" -d '${expectedBody}'`);
  });

  it('should handle GET requests', async () => {
    const getRequest = {
      ...testRequest,
      request: {
        ...testRequest.request,
        method: 'GET',
        body: { mode: 'none' }
      }
    };

    const result = await generateSnippet({
      language: curlLanguage,
      item: getRequest,
      collection: testCollection,
      shouldInterpolate: false
    });

    expect(result).toBe('curl -X GET https://api.example.com/{{endpoint}}');
  });

  it('should handle requests with different headers', async () => {
    const requestWithDifferentHeaders = {
      ...testRequest,
      request: {
        ...testRequest.request,
        headers: [
          { uid: 'h1', name: 'X-API-Key', value: '{{apiKey}}', enabled: true },
          { uid: 'h2', name: 'Accept', value: 'application/json', enabled: true },
          { uid: 'h3', name: 'User-Agent', value: 'TestApp/{{version}}', enabled: true }
        ]
      }
    };

    const collectionWithDifferentVars = {
      ...testCollection,
      globalEnvironmentVariables: {
        ...testCollection.globalEnvironmentVariables,
        apiKey: 'secret-key-456',
        version: '1.0.0'
      }
    };

    const result = await generateSnippet({
      language: curlLanguage,
      item: requestWithDifferentHeaders,
      collection: collectionWithDifferentVars,
      shouldInterpolate: true
    });

    // Body should have interpolated variables with proper formatting
    const expectedBody = `{
  "message": "Hello World",
  "count": 42
}`;
    expect(result).toBe(`curl -X POST https://api.example.com/data -H "Content-Type: application/json" -d '${expectedBody}'`);
  });

  it('should handle complex nested JSON body', async () => {
    const complexBody = {
      user: {
        name: '{{userName}}',
        settings: {
          theme: '{{userTheme}}',
          active: true
        }
      },
      data: {
        items: ['{{item1}}', '{{item2}}'],
        total: '{{totalCount}}'
      }
    };

    const requestWithComplexBody = {
      ...testRequest,
      request: {
        ...testRequest.request,
        body: {
          mode: 'json',
          json: JSON.stringify(complexBody, null, 2)
        }
      }
    };

    const collectionWithComplexVars = {
      ...testCollection,
      globalEnvironmentVariables: {
        ...testCollection.globalEnvironmentVariables,
        userName: 'Alice',
        userTheme: 'dark',
        item1: 'first',
        item2: 'second',
        totalCount: 100
      }
    };

    const result = await generateSnippet({
      language: curlLanguage,
      item: requestWithComplexBody,
      collection: collectionWithComplexVars,
      shouldInterpolate: true
    });

    const expectedComplexBody = JSON.stringify({
      user: {
        name: 'Alice',
        settings: {
          theme: 'dark',
          active: true
        }
      },
      data: {
        items: ['first', 'second'],
        total: '100'
      }
    }, null, 2);

    expect(result).toBe(`curl -X POST https://api.example.com/data -H "Content-Type: application/json" -d '${expectedComplexBody}'`);
  });

  it('should handle errors gracefully', async () => {
    // Set up the error mock after beforeEach has run
    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.fn(() => {
      throw new Error('Mock error!');
    });

    const originalConsoleError = console.error;
    console.error = jest.fn();

    const result = await generateSnippet({
      language: curlLanguage,
      item: testRequest,
      collection: testCollection,
      shouldInterpolate: false
    });

    expect(result).toBe('Error generating code snippet');

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;
    console.error = originalConsoleError;
  });

  it('should work with JavaScript language', async () => {
    const javascriptLanguage = { target: 'javascript', client: 'fetch' };

    // Echo the HAR's URL rather than a fixed string: with the toggle off that URL carries
    // buildHar's placeholder tokens, and restoring them is exactly what's under test.
    const mockSnippetOutput = (harRequest) => `fetch("${harRequest.url}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ "message": "Hello World", "count": 42 })
})`;

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn(() => mockSnippetOutput(harRequest))
    }));

    const result = await generateSnippet({
      language: javascriptLanguage,
      item: testRequest,
      collection: testCollection,
      shouldInterpolate: false
    });

    // URL should be replaced back to raw (un-interpolated) form
    const expectedJavaScriptCode = `fetch("https://api.example.com/{{endpoint}}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ "message": "Hello World", "count": 42 })
})`;
    expect(result).toBe(expectedJavaScriptCode);

    // Restore the original mock
    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;
  });

  it('should interpolate simple headers and body variables', async () => {
    const simpleTestRequest = {
      uid: 'test-123',
      name: 'simple test',
      type: 'http-request',
      request: {
        method: 'POST',
        url: 'https://api.test.com/{{endpoint}}',
        headers: [
          { uid: 'h1', name: 'Authorization', value: 'Bearer {{token}}', enabled: true },
          { uid: 'h2', name: 'X-User-ID', value: '{{userId}}', enabled: true },
          { uid: 'h3', name: 'Content-Type', value: 'application/json', enabled: true }
        ],
        body: {
          mode: 'json',
          json: '{"name": "{{userName}}", "email": "{{userEmail}}", "age": {{userAge}}}'
        }
      }
    };

    // Simple collection with clear variable values
    const simpleTestCollection = {
      root: {
        request: {
          auth: { mode: 'none' },
          headers: []
        }
      },
      globalEnvironmentVariables: {
        endpoint: 'users',
        token: 'abc123token',
        userId: 'user456',
        userName: 'John Smith',
        userEmail: 'john@test.com',
        userAge: 30
      },
      runtimeVariables: {},
      processEnvVariables: {}
    };

    const result = await generateSnippet({
      language: curlLanguage,
      item: simpleTestRequest,
      collection: simpleTestCollection,
      shouldInterpolate: true
    });

    const expectedInterpolatedBody = `{
  "name": "John Smith",
  "email": "john@test.com",
  "age": 30
}`;

    expect(result).toBe(`curl -X POST https://api.test.com/users -H "Content-Type: application/json" -d '${expectedInterpolatedBody}'`);
  });

  it('should NOT interpolate when shouldInterpolate is false', async () => {
    const simpleTestRequest = {
      uid: 'test-123',
      name: 'simple test',
      type: 'http-request',
      request: {
        method: 'POST',
        url: 'https://api.test.com/{{endpoint}}',
        headers: [
          { uid: 'h1', name: 'Authorization', value: 'Bearer {{token}}', enabled: true },
          { uid: 'h2', name: 'X-User-ID', value: '{{userId}}', enabled: true },
          { uid: 'h3', name: 'Content-Type', value: 'application/json', enabled: true }
        ],
        body: {
          mode: 'json',
          json: '{"name": "{{userName}}", "email": "{{userEmail}}", "age": {{userAge}}}'
        }
      }
    };

    const simpleTestCollection = {
      root: {
        request: {
          auth: { mode: 'none' },
          headers: []
        }
      },
      globalEnvironmentVariables: {
        endpoint: 'users',
        token: 'abc123token',
        userId: 'user456',
        userName: 'John Smith',
        userEmail: 'john@test.com',
        userAge: 30
      },
      runtimeVariables: {},
      processEnvVariables: {}
    };

    const result = await generateSnippet({
      language: curlLanguage,
      item: simpleTestRequest,
      collection: simpleTestCollection,
      shouldInterpolate: false
    });

    expect(result).toBe('curl -X POST https://api.test.com/{{endpoint}} -H "Content-Type: application/json" -d \'{"name": "{{userName}}", "email": "{{userEmail}}", "age": {{userAge}}}\'');
  });

  it('should interpolate auth credentials correctly', async () => {
    // Auth inheritance is resolved upstream in index.js before calling generateSnippet
    // So the item already has the resolved auth (not 'inherit' mode)
    const item = {
      request: {
        method: 'GET',
        url: 'https://api.example.com',
        auth: {
          mode: 'basic',
          basic: {
            username: '{{user}}',
            password: '{{pass}}'
          }
        }
      }
    };

    const collection = {
      root: {
        request: {
          auth: { mode: 'none' }
        }
      }
    };

    // buildHar handles `{{user}}` / `{{pass}}` interpolation via its
    // internal interpolateRequest pipeline and emits the Basic auth header
    // through authToHeaders. No mock override needed.
    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const language = { target: 'shell', client: 'curl' };

    await generateSnippet({
      language,
      item,
      collection,
      shouldInterpolate: true
    });

    const harRequest = mockedHTTPSnippet.mock.calls[0][0];

    // "admin:secret123" encoded is "YWRtaW46c2VjcmV0MTIz". HAR headers are
    expect(harRequest.headers).toContainEqual(
      expect.objectContaining({
        name: 'Authorization',
        value: 'Basic YWRtaW46c2VjcmV0MTIz'
      })
    );
  });
});

// Snippet should include inherited headers
describe('generateSnippet – header inclusion in output', () => {
  it('should include collection and folder headers in generated snippet', async () => {
    const language = { target: 'shell', client: 'curl' };

    const collection = {
      root: {
        request: {
          headers: [
            { name: 'X-Collection', value: 'c', enabled: true }
          ],
          auth: { mode: 'none' }
        }
      }
    };

    const folder = {
      uid: 'f1',
      type: 'folder',
      root: {
        request: {
          headers: [
            { name: 'X-Folder', value: 'f', enabled: true }
          ]
        }
      }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [],
        auth: { mode: 'none' }
      }
    };

    // Override tree path to include folder
    const utilsCollections = require('utils/collections/index');
    utilsCollections.getTreePathFromCollectionToItem.mockImplementation(() => [folder]);

    // Custom HTTPSnippet mock that outputs headers list
    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn(() => `HEADERS:${harRequest.headers.map((h) => h.name).join(',')}`)
    }));

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    // Restore original mock
    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    // buildHar's finalizeHeaders lowercases header names per HAR convention.
    expect(result).toContain('X-Collection');
    expect(result).toContain('X-Folder');
  });
});

describe('generateSnippet – Shell file body', () => {
  const language = { target: 'shell', client: 'curl' };
  const collection = {
    root: { request: { headers: [], auth: { mode: 'none' } } }
  };
  let originalHTTPSnippet;

  beforeEach(() => {
    originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;
  });

  afterEach(() => {
    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;
  });

  it.each([
    {
      description: 'uploads the selected file with its explicit content type',
      files: [{ filePath: 'files/order.json', selected: true, contentType: 'application/json' }],
      headers: [],
      expectedData: /--data-binary\s+(?:'@files\/order\.json'|"@files\/order\.json"|@files\/order\.json)(?=\s|$)/,
      expectedContentType: 'application/json'
    },
    {
      description: 'quotes a selected file path with spaces and uses its content type over conflicting headers',
      files: [
        { filePath: 'files/other.txt', selected: false, contentType: 'text/plain' },
        { filePath: 'files/order data.json', selected: true, contentType: 'application/json' }
      ],
      headers: [
        { name: 'content-type', value: 'text/plain', enabled: true },
        { name: 'Content-Type', value: 'application/xml', enabled: true }
      ],
      expectedData: /--data-binary\s+(['"])@files\/order data\.json\1(?=\s|$)/,
      expectedContentType: 'application/json'
    },
    {
      description: 'defaults to application/octet-stream for a file with no content type',
      files: [{ filePath: 'files/payload.bin', selected: true }],
      headers: [],
      expectedData: /--data-binary\s+(?:'@files\/payload\.bin'|"@files\/payload\.bin"|@files\/payload\.bin)(?=\s|$)/,
      expectedContentType: 'application/octet-stream'
    },
    {
      description: 'uploads a file with a multipart content type as raw bytes',
      files: [{ filePath: 'files/payload.bin', selected: true, contentType: 'multipart/form-data' }],
      headers: [],
      expectedData: /--data-binary\s+(?:'@files\/payload\.bin'|"@files\/payload\.bin"|@files\/payload\.bin)(?=\s|$)/,
      expectedContentType: 'multipart/form-data'
    },
    {
      description: 'uploads a file with a form-urlencoded content type as raw bytes',
      files: [{ filePath: 'files/payload.bin', selected: true, contentType: 'application/x-www-form-urlencoded' }],
      headers: [],
      expectedData: /--data-binary\s+(?:'@files\/payload\.bin'|"@files\/payload\.bin"|@files\/payload\.bin)(?=\s|$)/,
      expectedContentType: 'application/x-www-form-urlencoded'
    },
    {
      description: 'preserves the file path when it contains the encoded request path',
      url: 'https://example.com/order data',
      files: [{ filePath: 'files/order%20data', selected: true, contentType: 'application/json' }],
      headers: [],
      expectedData: /--data-binary\s+(?:'@files\/order%20data'|"@files\/order%20data"|@files\/order%20data)(?=\s|$)/,
      expectedContentType: 'application/json'
    }
  ])('$description', async ({ files, headers, expectedData, expectedContentType, url = 'https://example.com/orders' }) => {
    const item = {
      uid: 'r1',
      request: {
        method: 'PUT',
        url,
        headers,
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: files
        }
      }
    };

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    expect(result).toMatch(expectedData);
    const contentTypeHeaders = [...result.matchAll(/(?:--header|-H)\s+(['"])content-type:\s*([^'"]+)\1/gi)];
    expect(contentTypeHeaders.map((match) => match[2])).toEqual([expectedContentType]);
  });

  it('keeps collection-relative file paths portable and states the required working directory', async () => {
    const item = {
      uid: 'r1',
      request: {
        method: 'PUT',
        url: 'https://example.com/orders',
        headers: [],
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: [{ filePath: 'files/order.json', selected: true, contentType: 'application/json' }]
        }
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: { ...collection, pathname: '/workspace/bruno-collection' },
      shouldInterpolate: false
    });

    expect(result).toContain('# Run this command from the collection directory.');
    expect(result).toContain('--data-binary @files/order.json');
    expect(result).not.toContain('/workspace/bruno-collection');
  });

  it.each(['curl', 'httpie', 'wget'])('interpolates the selected file path for %s', async (client) => {
    const item = {
      uid: 'r1',
      request: {
        method: 'PUT',
        url: 'https://example.com/orders',
        headers: [],
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: [{ filePath: '{{fileDir}}/a.png', selected: true, contentType: 'image/png' }]
        }
      }
    };
    const collectionWithVariables = {
      ...collection,
      pathname: '/workspace/bruno-collection',
      globalEnvironmentVariables: { fileDir: 'uploads' }
    };

    const result = await generateSnippet({
      language: { target: 'shell', client },
      item,
      collection: collectionWithVariables,
      shouldInterpolate: true
    });

    expect(result).toContain('# Run this command from the collection directory.');
    expect(result).toContain('uploads/a.png');
    expect(result).not.toContain('/workspace/bruno-collection');
    expect(result).not.toContain('{{fileDir}}');
  });

  it.each([
    ['httpie', /<\s+'files\/order data\.png'$/, /Content-Type:image\/png/i],
    ['wget', /--body-file\s+'files\/order data\.png'(?=\s|$)/, /--header 'Content-Type: image\/png'/i]
  ])('uploads raw file bytes using %s', async (client, expectedData, expectedHeader) => {
    const item = {
      uid: 'r1',
      request: {
        method: 'PUT',
        url: 'https://example.com/orders',
        headers: [],
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: [
            { filePath: 'files/unselected.txt', selected: false, contentType: 'text/plain' },
            { filePath: 'files/order data.png', selected: true, contentType: 'image/png' }
          ]
        }
      }
    };

    const result = await generateSnippet({ language: { target: 'shell', client }, item, collection, shouldInterpolate: false });

    expect(result).toMatch(expectedData);
    expect(result).toMatch(expectedHeader);
    expect(result).not.toContain('files/unselected.txt');
  });

  it.each(['curl', 'httpie', 'wget'])('omits the file body when no file is selected using %s', async (client) => {
    const url = 'https://example.com/orders';
    const filePath = 'files/unselected.json';
    const item = {
      uid: 'r1',
      request: {
        method: 'put',
        url,
        headers: [],
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: [{ filePath, selected: false, contentType: 'application/json' }]
        }
      }
    };

    const result = await generateSnippet({ language: { target: 'shell', client }, item, collection });

    expect(result).toMatch(/(?:--request|--method|http) PUT\b/);
    expect(result).toContain(url);
    expect(result).not.toContain(filePath);
    expect(result).not.toMatch(/--(?:data(?:-binary|-raw)?|body-(?:data|file))\b|\s<\s/);
  });

  describe.each(['curl', 'httpie', 'wget'])('file selection edge cases using %s', (client) => {
    it.each([
      ['multiple unselected files', [
        { filePath: 'files/first.json', selected: false },
        { filePath: 'files/second.json', selected: false }
      ]],
      ['an empty file list', []],
      ['a missing file list', undefined]
    ])('omits the body for %s', async (_description, files) => {
      const url = 'https://example.com/orders';
      const item = {
        uid: 'r1',
        request: {
          method: 'put',
          url,
          headers: [{ name: 'X-Request-ID', value: '123', enabled: true }],
          auth: { mode: 'none' },
          body: { mode: 'file', file: files }
        }
      };

      const result = await generateSnippet({ language: { target: 'shell', client }, item, collection, shouldInterpolate: false });

      expect(result).toMatch(/(?:--request|--method|http) PUT\b/);
      expect(result).toContain(url);
      expect(result).toMatch(/X-Request-ID:\s*123/i);
      expect(result).not.toMatch(/files\/|--(?:data(?:-binary|-raw)?|body-(?:data|file))\b|\s<\s/);
    });
  });

  it.each(['curl', 'httpie', 'wget'])('generates a valid PUT method for an imported file request using %s', async (client) => {
    const item = {
      uid: 'r1',
      request: {
        method: 'put',
        url: 'https://example.com/orders',
        headers: [],
        auth: { mode: 'none' },
        body: {
          mode: 'file',
          file: [{ filePath: 'files/order.png', selected: true, contentType: 'image/png' }]
        }
      }
    };

    const result = await generateSnippet({ language: { target: 'shell', client }, item, collection, shouldInterpolate: false });

    expect(result).toMatch(/(?:--request|--method|http) PUT\b/);
  });
});

describe('generateSnippet – cookie header casing', () => {
  it('renames a `cookie` header to `Cookie` so curl no longer renders it twice', async () => {
    const language = { target: 'shell', client: 'curl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [{ name: 'cookie', value: 'cookie1=value1', enabled: true }],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('--header \'Cookie: cookie1=value1\'');
    expect(result).not.toContain('--cookie');
  });

  it('leaves a header already named `Cookie` rendering once, unaffected by the merge', async () => {
    const language = { target: 'shell', client: 'curl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [{ name: 'Cookie', value: 'cookie1=value1', enabled: true }],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('--header \'Cookie: cookie1=value1\'');
    expect(result).not.toContain('--cookie');
  });

  // Kept as a plain header, so HTTPSnippet never URI-encodes the value.
  it('does not corrupt a cookie value containing characters encodeURIComponent would escape', async () => {
    const language = { target: 'shell', client: 'curl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [{ name: 'cookie', value: 'session=abc+def/ghi==', enabled: true }],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('session=abc+def/ghi==');
    expect(result).not.toContain('%2B');
    expect(result).not.toContain('%2F');
    expect(result).not.toContain('%3D');
  });

  // Combines a `Cookie` and `cookie` header pair into one merged header.
  it('merges a `cookie` header into an existing `Cookie` header instead of overwriting it', async () => {
    const language = { target: 'shell', client: 'curl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [
          { name: 'Cookie', value: 'a=1', enabled: true },
          { name: 'cookie', value: 'b=2', enabled: true }
        ],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('--header \'Cookie: a=1; b=2\'');
    expect(result).not.toContain('--cookie');
    expect(result).toContain('a=1');
    expect(result).toContain('b=2');
  });

  it('renames a `cookie` header to `Cookie` so libcurl does not emit CURLOPT_COOKIE twice', async () => {
    const language = { target: 'c', client: 'libcurl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [{ name: 'cookie', value: 'cookie1=value1', enabled: true }],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('"Cookie: cookie1=value1"');
    expect(result).not.toContain('CURLOPT_COOKIE');
  });

  // Combines a `Cookie` and `cookie` header pair into one merged header.
  it('merges a `cookie` header into an existing `Cookie` header for libcurl instead of overwriting it', async () => {
    const language = { target: 'c', client: 'libcurl' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [
          { name: 'Cookie', value: 'a=1', enabled: true },
          { name: 'cookie', value: 'b=2', enabled: true }
        ],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('"Cookie: a=1; b=2"');
    expect(result).not.toContain('CURLOPT_COOKIE');
    expect(result).toContain('a=1');
    expect(result).toContain('b=2');
  });

  // Leaves the header name untouched for a non-curl target.
  it('does not rename a lowercase `cookie` header for non-curl targets', async () => {
    const language = { target: 'csharp', client: 'httpclient' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [{ name: 'cookie', value: 'cookie1=value1', enabled: true }],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('UseCookies = false,');
    expect(result).toContain('cookie1=value1');
  });

  // Folding still applies to non-curl targets; only the rename-to-`Cookie` is curl-specific.
  it('folds multiple case-varied `cookie` headers into one for non-curl targets too', async () => {
    const language = { target: 'csharp', client: 'httpclient' };

    const collection = {
      root: { request: { headers: [], auth: { mode: 'none' } } }
    };

    const item = {
      uid: 'r1',
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [
          { name: 'cookie', value: 'a=1', enabled: true },
          { name: 'COOKIE', value: 'b=2', enabled: true }
        ],
        auth: { mode: 'none' }
      }
    };

    const originalHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;

    const result = await generateSnippet({ language, item, collection, shouldInterpolate: false });

    require('httpsnippet').HTTPSnippet = originalHTTPSnippet;

    expect(result).toContain('{ "cookie", "a=1; b=2" }');
    expect(result).not.toContain('COOKIE');
  });
});

describe('generateSnippet with edge-case bodies', () => {
  const language = { target: 'shell', client: 'curl' };
  const baseCollection = { root: { request: { auth: { mode: 'none' }, headers: [] } } };

  it('should generate snippet for empty formUrlEncoded body when interpolation is disabled', async () => {
    const item = {
      uid: 'req1',
      request: {
        method: 'POST',
        url: 'https://example.com',
        headers: [],
        body: { mode: 'formUrlEncoded', formUrlEncoded: [] },
        auth: { mode: 'none' }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toMatch(/^curl -X POST/);
  });

  it('should generate snippet for empty multipartForm body when interpolation is disabled', async () => {
    const item = {
      uid: 'req2',
      request: {
        method: 'POST',
        url: 'https://example.com',
        headers: [],
        body: { mode: 'multipartForm' },
        auth: { mode: 'none' }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toMatch(/^curl -X POST/);
  });

  it('should generate snippet for undefined formUrlEncoded array with interpolation enabled', async () => {
    const item = {
      uid: 'req3',
      request: {
        method: 'POST',
        url: 'https://example.com',
        headers: [],
        body: { mode: 'formUrlEncoded' },
        auth: { mode: 'none' }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: true });
    expect(result).toMatch(/^curl -X POST/);
  });

  it('should generate snippet for empty multipartForm array with interpolation enabled', async () => {
    const item = {
      uid: 'req4',
      request: {
        method: 'POST',
        url: 'https://example.com',
        headers: [],
        body: { mode: 'multipartForm', multipartForm: [] },
        auth: { mode: 'none' }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: true });
    expect(result).toMatch(/^curl -X POST/);
  });
});

describe('generateSnippet with OAuth2 authentication', () => {
  const language = { target: 'shell', client: 'curl' };
  const baseCollection = { root: { request: { auth: { mode: 'none' }, headers: [] } } };

  beforeEach(() => {
    jest.clearAllMocks();
    // Restore default `getTreePathFromCollectionToItem` impl so previous
    // tests' folder-headers overrides don't leak into the OAuth2 tests
    // (which use baseCollection with no folders).
    const utilsCollections = require('utils/collections/index');
    utilsCollections.getTreePathFromCollectionToItem.mockImplementation(() => []);
    // OAuth2 → headers translation is now handled inside buildHar's
    // authToHeaders (matches the per-test bruno-common coverage), so this
    // describe no longer needs to mock `getAuthHeaders`.
    require('httpsnippet').HTTPSnippet = jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn(() => {
        const method = harRequest?.method || 'GET';
        const url = reconstructUrlForMock(harRequest);
        return `curl -X ${method} ${url}`;
      })
    }));
  });

  it('should include OAuth2 Bearer token in Authorization header when tokenPlacement is header', async () => {
    const item = {
      uid: 'oauth-req',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users',
        headers: [],
        auth: {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            tokenPlacement: 'header',
            tokenHeaderPrefix: 'Bearer',
            accessToken: 'test-access-token-123'
          }
        }
      }
    };

    await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });

    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const harCall = mockedHTTPSnippet.mock.calls[0][0];
    expect(harCall.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Authorization',
          value: 'Bearer test-access-token-123'
        })
      ])
    );
  });

  it('should use custom tokenHeaderPrefix when provided', async () => {
    const item = {
      uid: 'oauth-req-custom',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users',
        headers: [],
        auth: {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            tokenPlacement: 'header',
            tokenHeaderPrefix: 'OAuth',
            accessToken: 'custom-token-456'
          }
        }
      }
    };

    await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });

    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const harCall = mockedHTTPSnippet.mock.calls[0][0];
    expect(harCall.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Authorization',
          value: 'OAuth custom-token-456'
        })
      ])
    );
  });

  it('should not include Authorization header when tokenPlacement is url', async () => {
    const item = {
      uid: 'oauth-req-url',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users',
        headers: [],
        auth: {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            tokenPlacement: 'url',
            tokenQueryKey: 'access_token',
            accessToken: 'token-in-url'
          }
        }
      }
    };

    await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });

    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const harCall = mockedHTTPSnippet.mock.calls[0][0];
    const authHeader = harCall.headers.find((h) => h.name === 'Authorization');
    expect(authHeader).toBeUndefined();
  });

  it('should use placeholder when accessToken is not available', async () => {
    const item = {
      uid: 'oauth-req-placeholder',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users',
        headers: [],
        auth: {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            tokenPlacement: 'header',
            tokenHeaderPrefix: 'Bearer'
          }
        }
      }
    };

    await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });

    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const harCall = mockedHTTPSnippet.mock.calls[0][0];
    expect(harCall.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Authorization',
          value: 'Bearer <access_token>'
        })
      ])
    );
  });

  it('should handle empty tokenHeaderPrefix', async () => {
    const item = {
      uid: 'oauth-req-no-prefix',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users',
        headers: [],
        auth: {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            tokenPlacement: 'header',
            tokenHeaderPrefix: '',
            accessToken: 'token-without-prefix'
          }
        }
      }
    };

    await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });

    const { HTTPSnippet: mockedHTTPSnippet } = require('httpsnippet');
    const harCall = mockedHTTPSnippet.mock.calls[0][0];
    expect(harCall.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Authorization',
          value: 'token-without-prefix'
        })
      ])
    );
  });
});

describe('generateSnippet – digest and NTLM auth curl export', () => {
  const language = { target: 'shell', client: 'curl' };

  const baseCollection = {
    root: {
      request: {
        headers: [],
        auth: { mode: 'none' }
      }
    }
  };

  it('should add --digest flag and --user for digest auth', async () => {
    const item = {
      uid: 'digest-req',
      request: {
        method: 'GET',
        url: 'https://example.com/api',
        headers: [],
        body: { mode: 'none' },
        auth: {
          mode: 'digest',
          digest: {
            username: 'myuser',
            password: 'mypass'
          }
        }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toMatch(/^curl --digest --user 'myuser:mypass'/);
  });

  it('should add --ntlm flag and --user for NTLM auth', async () => {
    const item = {
      uid: 'ntlm-req',
      request: {
        method: 'GET',
        url: 'https://example.com/api',
        headers: [],
        body: { mode: 'none' },
        auth: {
          mode: 'ntlm',
          ntlm: {
            username: 'myuser',
            password: 'mypass'
          }
        }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toMatch(/^curl --ntlm --user 'myuser:mypass'/);
  });

  it('should handle digest auth with username only (no password)', async () => {
    const item = {
      uid: 'digest-no-pass',
      request: {
        method: 'GET',
        url: 'https://example.com/api',
        headers: [],
        body: { mode: 'none' },
        auth: {
          mode: 'digest',
          digest: {
            username: 'myuser',
            password: ''
          }
        }
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toMatch(/^curl --digest --user 'myuser'/);
  });
});

describe('generateSnippet – encodeUrl setting', () => {
  const language = { target: 'shell', client: 'curl' };
  const baseCollection = { root: { request: { auth: { mode: 'none' }, headers: [] } } };

  // Replicate HTTPSnippet's internal encoding to get encoded path+query
  const getEncodedPath = (url) => {
    const { parse } = require('url');
    const { stringify } = require('query-string');
    const parsed = parse(url, true, true);
    if (!parsed.query || Object.keys(parsed.query).length === 0) {
      return parsed.pathname;
    }
    const search = stringify(parsed.query, { sort: false });
    return search ? `${parsed.pathname}?${search}` : parsed.pathname;
  };

  const makeItem = (url, settings, draft) => ({
    uid: 'enc-req',
    request: {
      method: 'GET',
      url,
      headers: [],
      body: { mode: 'none' },
      auth: { mode: 'none' }
    },
    ...(settings !== undefined && { settings }),
    ...(draft !== undefined && { draft })
  });

  beforeEach(() => {
    jest.clearAllMocks();
    // Mock HTTPSnippet to simulate the real library's URL rendering. buildHar
    // strips the URL's query (bracket-key fix), so the visible URL is
    // `harRequest.url` + `harRequest.queryString` reassembled with
    // encodeURIComponent on each name/value pair — same shape the real
    // HTTPSnippet produces.
    require('httpsnippet').HTTPSnippet = jest.fn().mockImplementation((harRequest) => ({
      convert: jest.fn((target) => {
        const method = harRequest?.method || 'GET';
        const renderedUrl = reconstructUrlForMock(harRequest);
        const { parse } = require('url');
        const parsed = parse(renderedUrl, false, true);
        const encodedPath = getEncodedPath(renderedUrl);
        if (target === 'python') {
          return `conn.request("${method}", "${encodedPath}", headers=headers)`;
        }
        const fullEncodedUrl = `${parsed.protocol}//${parsed.host}${encodedPath}`;
        return `curl -X ${method} '${fullEncodedUrl}'`;
      })
    }));
  });

  it('should preserve equals signs in query values when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/api?token=abc123==&type=test';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('token=abc123==');
    // %3D = encoded '='
    expect(result).not.toContain('%3D');
  });

  it('should preserve email with plus alias and @ when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/invite?email=test+alias@example.com';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('email=test+alias@example.com');
  });

  it('should preserve redirect URL with colons and slashes when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/auth?redirect=https://other.com/callback&scope=read';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('redirect=https://other.com/callback');
    // %3A = encoded ':'
    expect(result).not.toContain('%3A');
    // %2F = encoded '/'
    expect(result).not.toContain('%2F');
  });

  it('should preserve comma-separated values when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/filter?tags=a,b,c&time=10:30';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('tags=a,b,c');
    expect(result).toContain('time=10:30');
  });

  it('should encode URL when encodeUrl is true', async () => {
    const rawUrl = 'https://example.com/api?token=abc123==&type=test';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // %3D%3D = encoded '=='
    expect(result).toContain('%3D%3D');
  });

  it('should preserve raw URL when settings are absent (encodeUrl defaults to false)', async () => {
    const rawUrl = 'https://example.com/auth?redirect=https://other.com/callback';
    const item = makeItem(rawUrl);

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('redirect=https://other.com/callback');
    // %3A = encoded ':'
    expect(result).not.toContain('%3A');
  });

  it('should be a no-op for URLs without query params and no encoding needed', async () => {
    const rawUrl = 'https://example.com/api/users';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe(`curl -X GET '${rawUrl}'`);
  });

  it('should preserve spaces in pathname when encodeUrl is false and rawUrl is provided', async () => {
    const encodedUrl = 'https://example.com/my%20path/hello%20world?token=abc123==';
    const item = {
      ...makeItem(encodedUrl, { encodeUrl: false }),
      rawUrl: 'https://example.com/my path/hello world?token=abc123=='
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('/my path/hello world?token=abc123==');
    expect(result).not.toContain('%20');
    expect(result).not.toContain('%3D');
  });

  it('should preserve spaces in pathname without query params when encodeUrl is false', async () => {
    const encodedUrl = 'https://example.com/my%20path/hello%20world';
    const item = {
      ...makeItem(encodedUrl, { encodeUrl: false }),
      rawUrl: 'https://example.com/my path/hello world'
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('/my path/hello world');
    expect(result).not.toContain('%20');
  });

  it('should preserve spaces in path-only targets (e.g., python) when encodeUrl is false', async () => {
    const pythonLanguage = { target: 'python', client: 'python3' };
    const encodedUrl = 'https://example.com/my%20path/hello%20world?q=test';
    const item = {
      ...makeItem(encodedUrl, { encodeUrl: false }),
      rawUrl: 'https://example.com/my path/hello world?q=test'
    };

    const result = await generateSnippet({ language: pythonLanguage, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('/my path/hello world?q=test');
    expect(result).not.toContain('%20');
  });

  it('should preserve spaces in query values when encodeUrl is false and rawUrl is provided', async () => {
    const encodedUrl = 'https://example.com/api?token=abc%20123==&type=test';
    const item = {
      ...makeItem(encodedUrl, { encodeUrl: false }),
      rawUrl: 'https://example.com/api?token=abc 123==&type=test'
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('token=abc 123==');
    expect(result).not.toContain('%20');
    expect(result).not.toContain('%3D');
  });

  it('should still work when rawUrl is not provided (backward compatibility)', async () => {
    const rawUrl = 'https://example.com/api?token=abc123==&type=test';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('token=abc123==');
    expect(result).not.toContain('%3D');
  });

  it('should keep spaces as %20 for http target when encodeUrl is false (HTTP spec compliance)', async () => {
    const httpLanguage = { target: 'http', client: 'http1.1' };
    const encodedUrl = 'https://example.com/api?token=abc%20123==&type=test';
    const item = {
      ...makeItem(encodedUrl, { encodeUrl: false }),
      rawUrl: 'https://example.com/api?token=abc 123==&type=test'
    };
    const result = await generateSnippet({ language: httpLanguage, item, collection: baseCollection, shouldInterpolate: false });
    // Spaces must remain encoded for valid HTTP request line
    expect(result).toContain('%20');
    // But other chars like = should still be decoded
    expect(result).not.toContain('%3D');
  });

  it('should preserve user-typed %20 when encodeUrl is false (not decode to space)', async () => {
    const preEncodedUrl = 'https://example.com/api?token=abc%20123%3D%3D&type=test';
    const item = {
      ...makeItem(preEncodedUrl, { encodeUrl: false }),
      rawUrl: preEncodedUrl // rawUrl has %20 intact (no decodeURI applied)
    };
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // %20 should be preserved, not decoded to a literal space
    expect(result).toContain('%20');
    // %3D should also be preserved
    expect(result).toContain('%3D%3D');
    // No double-encoding
    expect(result).not.toContain('%2520');
    expect(result).not.toContain('%253D');
  });

  it('should double-encode pre-encoded %20 when encodeUrl is true', async () => {
    const preEncodedUrl = 'https://example.com/api?token=abc%20123%3D%3D&type=test';
    const item = {
      ...makeItem(preEncodedUrl, { encodeUrl: true }),
      rawUrl: preEncodedUrl
    };
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // %20 → %2520 because encodeURIComponent encodes the literal '%' in the already-encoded value
    expect(result).toContain('%2520');
    // %3D → %253D for the same reason
    expect(result).toContain('%253D');
  });

  it('should preserve OData-style paths with parenthesized params when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/odata/Products(123)/Categories(456)?$expand=Items&$filter=Price gt 10';
    const item = {
      ...makeItem(rawUrl, { encodeUrl: false }),
      rawUrl
    };
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('Products(123)/Categories(456)');
    expect(result).toContain('$expand=Items');
    expect(result).toContain('$filter=Price gt 10');
    // $ should not be encoded
    expect(result).not.toContain('%24');
  });

  it('should use draft settings when draft exists', async () => {
    const rawUrl = 'https://example.com/api?token=abc123==&type=test';
    const item = makeItem(rawUrl, { encodeUrl: true }, { settings: { encodeUrl: false } });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('token=abc123==');
    // %3D%3D = encoded '=='
    expect(result).not.toContain('%3D%3D');
  });

  it('should replace encoded path for targets that use only path+query (e.g., python http.client)', async () => {
    const pythonLanguage = { target: 'python', client: 'python3' };
    const rawUrl = 'https://example.com/api?token=abc123==&type=test';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language: pythonLanguage, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('/api?token=abc123==&type=test');
    // %3D = encoded '='
    expect(result).not.toContain('%3D');
  });

  it('should preserve URL fragment (#) in snippet when encodeUrl is false', async () => {
    // OFF preserves the user's URL byte-for-byte, including the literal `#`.
    // This is the only mode that retains fragment semantics — toggle OFF when
    // you want `#section` to survive as a fragment.
    const rawUrl = 'https://example.com/api?token=abc==#section';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('#section');
    expect(result).toContain('token=abc==');
    expect(result).not.toContain('%3D');
  });

  it('should encode URL fragment (#) as %23 data when encodeUrl is true', async () => {
    const rawUrl = 'https://example.com/api?token=abc==#section';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // Option C: `#` is treated as data, encoded to %23. No literal `#` should
    // remain — fragment semantics are lost in ON mode by design (predictable
    // "URL Encoding ON encodes everything special" behavior).
    expect(result).not.toContain('#section');
    expect(result).toContain('%23section');
    expect(result).toContain('%3D%3D');
  });

  it('should single-encode spaces and special chars when encodeUrl is true', async () => {
    // `request.url` carries the user's literal bytes — spaces and `@` here — so encodeUrl()
    // encodes them exactly once: space → %20, @ → %40. The double-encoding this guards
    // against came from the URL reaching buildHar already run through new URL().
    const item = makeItem('https://example.com/api?name=abc os&email=user@test.com', { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // space → %20 (single encoding, not %2520)
    expect(result).toContain('%20');
    expect(result).not.toContain('%2520');
    // @ → %40 (single encoding, not %2540)
    expect(result).toContain('%40');
    expect(result).not.toContain('%2540');
  });

  it('should encode special chars in query values when encodeUrl is true (e.g., redirect URLs)', async () => {
    const rawUrl = 'https://example.com/auth?redirect=https://other.com/callback&scope=read';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // : → %3A, / → %2F when encodeURIComponent is applied to query values
    expect(result).toContain('%3A');
    expect(result).toContain('%2F');
  });

  it('should encode fragment as data and apply encodeUrl when both are present and encodeUrl is true', async () => {
    const rawUrl = 'https://example.com/api?redirect=https://other.com/cb#section';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    // `#` encoded to %23 as part of the query value (Option C).
    expect(result).not.toContain('#section');
    expect(result).toContain('%23section');
    expect(result).toContain('%3A');
    expect(result).toContain('%2F');
  });

  it('should be a no-op for path-only URLs when encodeUrl is true (no query params to encode)', async () => {
    const rawUrl = 'https://example.com/api/users';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe(`curl -X GET '${rawUrl}'`);
  });

  it('should preserve raw URL with multiple query params in non-alphabetical order when encodeUrl is false', async () => {
    const rawUrl = 'https://example.com/api?start=2026-02-01T00:00:00.000Z&a=b';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe(`curl -X GET '${rawUrl}'`);
  });

  it('should encode URL with multiple query params in non-alphabetical order when encodeUrl is true', async () => {
    const rawUrl = 'https://example.com/api?start=2026-02-01T00:00:00.000Z&a=b';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe('curl -X GET \'https://example.com/api?start=2026-02-01T00%3A00%3A00.000Z&a=b\'');
  });

  it('should preserve param order in raw URL when encodeUrl is false and params are reverse-alphabetical', async () => {
    const rawUrl = 'https://example.com/api?z=last&a=first&m=middle';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe(`curl -X GET '${rawUrl}'`);
  });

  it('should preserve the host:port colon (not %3A) when encodeUrl is true', async () => {
    // Local-dev `host:port` authority. The port colon must survive un-encoded:
    // encodeUrl leaves the authority alone because the scheme is present (the
    // codegen path prepends http:// upstream), so a bogus `localhost%3A6000`
    // host can never reach the snippet.
    const rawUrl = 'http://localhost:6000/echo-request';
    const item = makeItem(rawUrl, { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('http://localhost:6000/echo-request');
    expect(result).not.toContain('localhost%3A6000');
  });

  it('should preserve the host:port colon when encodeUrl is false', async () => {
    const rawUrl = 'http://localhost:6000/echo-request';
    const item = makeItem(rawUrl, { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('http://localhost:6000/echo-request');
    expect(result).not.toContain('localhost%3A6000');
  });

  it('normalizes a bare host:port to an http:// URL', async () => {
    const item = makeItem('localhost:6000/echo-request', { encodeUrl: true });
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toBe(`curl -X GET 'http://localhost:6000/echo-request'`);
    expect(result).not.toContain('localhost%3A6000');
  });

  it('preserves a colon inside a path segment when encodeUrl is false', async () => {
    const item = makeItem('http://localhost:6000/values:colon', { encodeUrl: false });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('http://localhost:6000/values:colon');
    expect(result).not.toContain('%3A');
  });

  it('encodes a colon inside a path segment when encodeUrl is true', async () => {
    const item = makeItem('http://localhost:6000/values:colon', { encodeUrl: true });

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).toContain('http://localhost:6000/values%3Acolon');
  });

  it('encodes a colon path segment while substituting a declared path param', async () => {
    const item = {
      ...makeItem('http://localhost:6000/users/:userId/values:colon', { encodeUrl: true }),
      request: {
        method: 'GET',
        url: 'http://localhost:6000/users/:userId/values:colon',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: [{ name: 'userId', value: '123', type: 'path', enabled: true }]
      }
    };

    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: true });
    expect(result).toContain('/users/123/values%3Acolon');
  });
});

// ---------------------------------------------------------------------------
// Regression: HTTPSnippet HAR-validator rejects chars URL.canParse accepts.
// snippet-generator pre-encodes the URL before HAR build so the validator
// accepts; the toggle-driven replaceAll then swaps the encoded form back to
// the user's raw form when toggle is OFF.
// ---------------------------------------------------------------------------
describe('generateSnippet – pre-encode URL before HAR (HTTPSnippet validator regression)', () => {
  const language = { target: 'shell', client: 'curl' };
  const baseCollection = { root: { request: { auth: { mode: 'none' }, headers: [] } } };

  const makeItem = (url, settings) => ({
    uid: 'pre-enc-req',
    request: {
      method: 'GET',
      url,
      headers: [],
      body: { mode: 'none' },
      auth: { mode: 'none' }
    },
    ...(settings !== undefined && { settings })
  });

  it('does not throw for path-param value with literal space (user-reported `aaa bbb`)', async () => {
    // Repro: URL `https://example.com/users/:id` with `id = aaa bbb`.
    // After interpolateUrlPathParams (raw mode) the URL has a literal space:
    // `https://example.com/users/aaa bbb`. HTTPSnippet's HAR validator
    // rejects it → "Error generating code snippet". Pre-encoding turns the
    // space into %20 so the validator accepts.
    const item = makeItem('https://example.com/users/aaa bbb', { encodeUrl: false });
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).not.toBe('Error generating code snippet');
  });

  it('does not throw for literal [ and ] in URL path', async () => {
    const item = makeItem('https://example.com/api/list[1]', { encodeUrl: false });
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).not.toBe('Error generating code snippet');
  });

  it('does not throw for < and > in URL path', async () => {
    const item = makeItem('https://example.com/api/<token>', { encodeUrl: false });
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).not.toBe('Error generating code snippet');
  });

  it('does not throw for raw unicode in URL path', async () => {
    const item = makeItem('https://example.com/users/José', { encodeUrl: false });
    const result = await generateSnippet({ language, item, collection: baseCollection, shouldInterpolate: false });
    expect(result).not.toBe('Error generating code snippet');
  });
});

describe('generateSnippet – URL interpolation behavior', () => {
  const language = { target: 'shell', client: 'curl' };
  const baseCollection = {
    root: { request: { auth: { mode: 'none' }, headers: [] } },
    globalEnvironmentVariables: {
      host: 'https://api.example.com'
    },
    runtimeVariables: {},
    processEnvVariables: {}
  };

  it('should NOT interpolate URL variables when shouldInterpolate is false', async () => {
    const item = {
      uid: 'url-test-1',
      request: {
        method: 'GET',
        url: '{{host}}/ping',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: []
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{host}}/ping');
    expect(result).not.toContain('https://api.example.com/ping');
  });

  it('should interpolate URL variables when shouldInterpolate is true', async () => {
    const item = {
      uid: 'url-test-2',
      request: {
        method: 'GET',
        url: '{{host}}/ping',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: []
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: true
    });

    expect(result).toContain('https://api.example.com/ping');
    expect(result).not.toContain('{{host}}');
  });

  it('should NOT interpolate URL path params when shouldInterpolate is false', async () => {
    const item = {
      uid: 'url-test-3',
      request: {
        method: 'GET',
        url: 'https://api.example.com/users/:userId',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: [
          { name: 'userId', value: '123', type: 'path', enabled: true }
        ]
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('/users/:userId');
    expect(result).not.toContain('/users/123');
  });

  it('should interpolate both URL variables and path params when shouldInterpolate is true', async () => {
    const item = {
      uid: 'url-test-4',
      request: {
        method: 'GET',
        url: '{{host}}/users/:userId',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: [
          { name: 'userId', value: '123', type: 'path', enabled: true }
        ]
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: true
    });

    expect(result).toContain('https://api.example.com/users/123');
    expect(result).not.toContain('{{host}}');
    expect(result).not.toContain(':userId');
  });

  // A variable with no value behind it must not be treated differently from one that
  // resolves: interpolation off renders the URL as typed either way.
  it('should render an unresolved {{var}} when shouldInterpolate is false', async () => {
    const item = {
      uid: 'url-test-unresolved-host',
      request: {
        method: 'GET',
        url: '{{missingHost}}/ping',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: []
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).not.toBe('Error generating code snippet');
    expect(result).toContain('{{missingHost}}/ping');
  });

  it('should render a mix of resolvable and unresolved variables when shouldInterpolate is false', async () => {
    const item = {
      uid: 'url-test-unresolved-segment',
      request: {
        method: 'GET',
        url: '{{host}}/users/{{missingId}}',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: []
      }
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{host}}/users/{{missingId}}');
    expect(result).not.toContain('%7B%7B');
  });

  it('should preserve template URL when rawUrl is set and shouldInterpolate is false', async () => {
    const item = {
      uid: 'url-test-rawurl',
      request: {
        method: 'GET',
        url: '{{host}}/ping',
        headers: [],
        body: { mode: 'none' },
        auth: { mode: 'none' },
        params: []
      },
      rawUrl: 'https://api.example.com/ping'
    };

    const result = await generateSnippet({
      language,
      item,
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{host}}/ping');
    expect(result).not.toContain('https://api.example.com/ping');
  });
});

describe('generateSnippet – URL templates survive real httpsnippet targets', () => {
  const baseCollection = {
    root: { request: { auth: { mode: 'none' }, headers: [] } },
    globalEnvironmentVariables: {
      host: 'https://api.example.com',
      webhookUrl: 'https://hooks.example.com/services/T00/B00/SECRET',
      signingKey: 'sk-live+AbC123',
      proto: 'https'
    },
    runtimeVariables: {},
    processEnvVariables: {}
  };

  const makeItem = (url, params = []) => ({
    uid: 'real-snippet',
    request: { method: 'GET', url, headers: [], body: { mode: 'none' }, auth: { mode: 'none' }, params }
  });

  let mockedHTTPSnippet;

  beforeAll(() => {
    mockedHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;
  });

  afterAll(() => {
    require('httpsnippet').HTTPSnippet = mockedHTTPSnippet;
  });

  it.each([
    ['python', 'requests'],
    ['javascript', 'axios'],
    ['node', 'axios']
  ])('%s/%s renders the query separately and still keeps the template', async (target, client) => {
    const result = await generateSnippet({
      language: { target, client },
      item: makeItem('{{webhookUrl}}/data?page=1'),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{webhookUrl}}');
    expect(result).not.toContain('SECRET');
  });

  it('keeps the template when the resolved value holds a character encodeUrl would rewrite', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{host}}/v1/{{signingKey}}/data'),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{signingKey}}');
    expect(result).not.toContain('sk-live+AbC123');
  });

  it('leaves a path param literal rather than percent-encoding it', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{host}}/users/:userId', [{ name: 'userId', value: '123', type: 'path', enabled: true }]),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('/users/:userId');
    expect(result).not.toContain('%3AuserId');
    expect(result).not.toContain('/users/123');
  });

  it('keeps a literal colon in a path segment (issue #8771)', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('http://localhost:6000/values:colon'),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('http://localhost:6000/values:colon');
    expect(result).not.toContain('%3A');
  });

  // The URL gate only inspects the URL, so interpolation ON with an unresolved *header*
  // variable does reach the generator — it has to render the `{{var}}` rather than throw.
  it('renders an unresolved header {{var}} when interpolation is on', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: {
        uid: 'real-snippet-unresolved-header',
        request: {
          method: 'GET',
          url: '{{host}}/ping',
          headers: [{ name: 'x-api-key', value: '{{missingKey}}', enabled: true }],
          body: { mode: 'none' },
          auth: { mode: 'none' },
          params: []
        }
      },
      collection: baseCollection,
      shouldInterpolate: true
    });

    expect(result).not.toBe('Error generating code snippet');
    expect(result).toContain('{{missingKey}}');
    expect(result).toContain('https://api.example.com/ping');
  });

  it('renders an unresolved {{var}} rather than erroring when interpolation is off', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{missingHost}}/ping'),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).not.toBe('Error generating code snippet');
    expect(result).toContain('{{missingHost}}/ping');
  });

  it('resolves variables and path params when shouldInterpolate is true', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{host}}/users/:userId', [{ name: 'userId', value: '123', type: 'path', enabled: true }]),
      collection: baseCollection,
      shouldInterpolate: true
    });

    expect(result).toContain('https://api.example.com/users/123');
    expect(result).not.toContain('{{host}}');
    expect(result).not.toContain(':userId');
  });

  // The URL bar syncs query params into request.params, so that array — not the URL
  // string — is what reaches har.queryString. HTTPSnippet percent-encodes those values.
  it('keeps {{var}} in a query value, matching how the URL and headers behave', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{host}}/get?token={{signingKey}}', [
        { name: 'token', value: '{{signingKey}}', type: 'query', enabled: true }
      ]),
      collection: baseCollection,
      shouldInterpolate: false
    });

    expect(result).toContain('{{host}}/get?token={{signingKey}}');
    expect(result).not.toContain('%7B%7B');
    expect(result).not.toContain('sk-live+AbC123');
  });

  it('resolves a query value when shouldInterpolate is true', async () => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem('{{host}}/get?token={{signingKey}}', [
        { name: 'token', value: '{{signingKey}}', type: 'query', enabled: true }
      ]),
      collection: baseCollection,
      shouldInterpolate: true
    });

    // The `+` stays literal: encodeUrl is off, and OFF is byte-for-byte by contract.
    expect(result).toContain('token=sk-live+AbC123');
    expect(result).not.toContain('{{signingKey}}');
  });

  it.each([
    ['scheme from a variable', '{{proto}}://api.example.com/ping'],
    ['scheme and host from variables', '{{proto}}://{{host}}/ping'],
    ['user-typed non-http scheme', 'ftp://files.example.com/pub']
  ])('emits the origin exactly once — %s', async (_label, url) => {
    const result = await generateSnippet({
      language: { target: 'shell', client: 'curl' },
      item: makeItem(url),
      collection: baseCollection,
      shouldInterpolate: false
    });

    const [, origin, path] = url.match(/^(.*:\/\/[^/?#]*)(.*)$/);
    expect(result).toContain(url);
    expect(result).not.toContain(`${origin}${origin}`);
    expect(result).not.toContain(`${origin}${path}${path}`);
  });

  describe('clients that split host from path', () => {
    // python3 emits `http.client.HTTPConnection(host)` plus a separate request path.
    const language = { target: 'python', client: 'python3' };
    const item = () => makeItem('{{webhookUrl}}/data?page=1');

    it('preserves the template and leaks nothing when interpolation is off', async () => {
      const result = await generateSnippet({
        language, item: item(), collection: baseCollection, shouldInterpolate: false
      });

      expect(result).toContain('{{webhookUrl}}');
      expect(result).not.toContain('SECRET');
      expect(result).not.toContain('hooks.example.com');
    });

    it('splits host and path correctly when interpolation is on', async () => {
      const result = await generateSnippet({
        language, item: item(), collection: baseCollection, shouldInterpolate: true
      });

      expect(result).toContain('hooks.example.com');
      expect(result).toContain('/services/T00/B00/SECRET/data');
      expect(result).not.toContain('{{webhookUrl}}');
    });
  });
});

describe('generateSnippet – URL with a query but no path (real httpsnippet targets)', () => {
  const { availableTargets } = jest.requireActual('httpsnippet');

  const baseCollection = {
    root: { request: { auth: { mode: 'none' }, headers: [] } },
    globalEnvironmentVariables: {},
    runtimeVariables: {},
    processEnvVariables: {}
  };

  const makeItem = (url, settings) => ({
    uid: 'path-less-url-req',
    request: { method: 'GET', url, headers: [], body: { mode: 'none' }, auth: { mode: 'none' } },
    settings
  });

  const generate = (language, url, settings) =>
    generateSnippet({ language, item: makeItem(url, settings), collection: baseCollection, shouldInterpolate: false });

  let mockedHTTPSnippet;

  beforeAll(() => {
    mockedHTTPSnippet = require('httpsnippet').HTTPSnippet;
    require('httpsnippet').HTTPSnippet = jest.requireActual('httpsnippet').HTTPSnippet;
  });

  afterAll(() => {
    require('httpsnippet').HTTPSnippet = mockedHTTPSnippet;
  });

  const url = 'http://example.com?x=1&y=2';

  // These targets print only the request target (path + query), which must start with `/`.
  const requestTargetCases = [
    ['http/http1.1', { target: 'http', client: 'http1.1' }, 'GET /?x=1&y=2 HTTP/1.1'],
    ['node/native', { target: 'node', client: 'native' }, 'path: \'/?x=1&y=2\''],
    ['python/python3', { target: 'python', client: 'python3' }, 'conn.request("GET", "/?x=1&y=2")']
  ];

  describe.each([false, true])('encodeUrl: %s', (encodeUrl) => {
    it.each(requestTargetCases)('keeps the leading slash of the request target for %s', async (_label, language, expected) => {
      const result = await generate(language, url, { encodeUrl });
      expect(result).toContain(expected);
    });
  });

  it('still shows the URL as typed where the snippet prints the full URL', async () => {
    const result = await generate({ target: 'shell', client: 'curl' }, url, { encodeUrl: false });
    expect(result).toContain('http://example.com?x=1&y=2');
  });

  describe('query with characters that URL encoding changes', () => {
    const rawUrl = 'http://example.com?filter[name]=x';
    const rawCases = [
      ['http/http1.1', { target: 'http', client: 'http1.1' }, 'GET /?filter[name]=x HTTP/1.1'],
      ['node/native', { target: 'node', client: 'native' }, 'path: \'/?filter[name]=x\''],
      ['python/python3', { target: 'python', client: 'python3' }, 'conn.request("GET", "/?filter[name]=x")']
    ];

    it.each(rawCases)('shows the query as typed after the leading slash for %s when URL encoding is off', async (_label, language, expected) => {
      const result = await generate(language, rawUrl, { encodeUrl: false });
      expect(result).toContain(expected);
    });

    it('shows the encoded query when URL encoding is on', async () => {
      const result = await generate({ target: 'http', client: 'http1.1' }, rawUrl, { encodeUrl: true });
      expect(result).toContain('GET /?filter%5Bname%5D=x HTTP/1.1');
    });
  });

  // `http://host?x=1` and `http://host/?x=1` are the same request, so every target must print the same snippet,
  // apart from the full URL, which is shown as typed.
  describe.each([false, true])('a path-less URL matches the same URL with an explicit "/" (encodeUrl: %s)', (encodeUrl) => {
    const languages = availableTargets().flatMap((target) =>
      target.clients.map((client) => [`${target.key}/${client.key}`, { target: target.key, client: client.key }])
    );

    it.each(languages)('%s', async (_label, language) => {
      const pathLess = await generate(language, 'http://example.com?filter[name]=x&y=2', { encodeUrl });
      const withSlash = await generate(language, 'http://example.com/?filter[name]=x&y=2', { encodeUrl });
      expect(pathLess).toBe(withSlash.split('example.com/?').join('example.com?'));
    });
  });

  it('does not change a URL that has a path', async () => {
    const result = await generate({ target: 'http', client: 'http1.1' }, 'http://example.com/api?x=1&y=2', { encodeUrl: false });
    expect(result).toContain('GET /api?x=1&y=2 HTTP/1.1');
  });
});
