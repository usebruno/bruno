const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
jest.mock('../../src/utils/filesystem', () => ({
  isLargeFile: jest.fn()
}));
const fs = require('node:fs');
const path = require('node:path');
const filesystemUtils = require('../../src/utils/filesystem');
const prepareRequest = require('../../src/runner/prepare-request');

describe('prepare-request: prepareRequest', () => {
  describe('Decomments request body', () => {
    it('If request body is valid JSON', async () => {
      const body = { mode: 'json', json: '{\n"test": "{{someVar}}" // comment\n}' };
      const expected = `{
\"test\": \"{{someVar}}\" 
}`;
      const result = await prepareRequest({ request: { body } });
      expect(result.data).toEqual(expected);
    });

    it('If request body is not valid JSON', async () => {
      const body = { mode: 'json', json: '{\n"test": {{someVar}} // comment\n}' };
      const expected = `{
\"test\": {{someVar}} 
}`;
      const result = await prepareRequest({ request: { body } });
      expect(result.data).toEqual(expected);
    });
  });

  describe('Empty JSON body', () => {
    it.each([undefined, ''])('Sets content-type application/json when the json body is %p', async (json) => {
      const body = { mode: 'json', json };
      const result = await prepareRequest({ request: { method: 'POST', body } });
      expect(result.headers['content-type']).toBe('application/json');
      expect(result.data).toBeUndefined();
    });

    it('Keeps a content-type header the user has set', async () => {
      const body = { mode: 'json', json: '' };
      const headers = [{ name: 'Content-Type', value: 'application/vnd.api+json', enabled: true }];
      const result = await prepareRequest({ request: { method: 'POST', body, headers } });
      expect(result.headers).toHaveProperty('Content-Type', 'application/vnd.api+json');
      expect(result.headers).not.toHaveProperty('content-type');
    });
  });

  describe('Header entries', () => {
    it('Should emit headerEntries in row order with disabled rows flagged, and one entry per enabled name', async () => {
      const request = {
        method: 'GET',
        url: 'https://usebruno.com',
        body: { mode: 'none' },
        headers: [
          { name: 'x-on', value: 'on', enabled: true },
          { name: 'x-off', value: 'off', enabled: false },
          { name: '', value: 'nameless', enabled: true },
          { name: 'x-on', value: 'last-wins', enabled: true }
        ],
        auth: { mode: 'none' }
      };
      const result = await prepareRequest({ request });
      expect(result.headers['x-on']).toBe('last-wins');
      expect(result.headers).not.toHaveProperty('x-off');
      expect(result.headerEntries).toEqual([
        { key: 'x-on', value: 'last-wins' },
        { key: 'x-off', value: 'off', disabled: true }
      ]);
    });
  });

  describe('Properly maps inherited auth from collectionRoot', () => {
    // Initialize Test Fixtures
    let collection, item;

    beforeEach(() => {
      collection = {
        name: 'Test Collection',
        root: {
          request: {
            auth: {}
          }
        }
      };

      item = {
        name: 'Test Request',
        type: 'http-request',
        request: {
          method: 'GET',
          headers: [],
          params: [],
          url: 'https://usebruno.com',
          auth: {
            mode: 'inherit'
          },
          script: {
            req: 'console.log("Pre Request")',
            res: 'console.log("Post Response")'
          }
        }
      };
    });

    describe('API Key Authentication', () => {
      it('If collection auth is apikey in header', async () => {
        collection.root.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'header'
          }
        };

        const result = await prepareRequest(item, collection);
        expect(result.headers).toHaveProperty('x-api-key', '{{apiKey}}');
        expect(result.apiKeyHeaderName).toEqual('x-api-key');
      });

      it('If collection auth is apikey in header and request has existing headers', async () => {
        collection.root.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'header'
          }
        };

        item.request.headers.push({ name: 'Content-Type', value: 'application/json', enabled: true });
        const result = await prepareRequest(item, collection);
        expect(result.headers).toHaveProperty('Content-Type', 'application/json');
        expect(result.headers).toHaveProperty('x-api-key', '{{apiKey}}');
        expect(result.apiKeyHeaderName).toEqual('x-api-key');
      });

      it('If collection auth is apikey in query parameters', async () => {
        collection.root.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'queryparams'
          }
        };

        const urlObj = new URL(item.request.url);
        urlObj.searchParams.set(collection.root.request.auth.apikey.key, collection.root.request.auth.apikey.value);

        const expected = urlObj.toString();
        const result = await prepareRequest(item, collection);
        expect(result.url).toEqual(expected);
        expect(result.apiKeyHeaderName).toBeUndefined();
      });
    });

    describe('Basic Authentication', () => {
      it('If collection auth is basic auth', async () => {
        collection.root.request.auth = {
          mode: 'basic',
          basic: {
            username: 'testUser',
            password: 'testPass123'
          }
        };

        const result = await prepareRequest(item, collection);
        const expected = { username: 'testUser', password: 'testPass123' };
        expect(result.basicAuth).toEqual(expected);
      });
    });

    describe('Bearer Token Authentication', () => {
      it('If collection auth is bearer token', async () => {
        collection.root.request.auth = {
          mode: 'bearer',
          bearer: {
            token: 'token'
          }
        };

        const result = await prepareRequest(item, collection);
        expect(result.headers).toHaveProperty('Authorization', 'Bearer token');
      });

      it('If collection auth is bearer token and request has existing headers', async () => {
        collection.root.request.auth = {
          mode: 'bearer',
          bearer: {
            token: 'token'
          }
        };

        item.request.headers.push({ name: 'Content-Type', value: 'application/json', enabled: true });

        const result = await prepareRequest(item, collection);
        expect(result.headers).toHaveProperty('Authorization', 'Bearer token');
        expect(result.headers).toHaveProperty('Content-Type', 'application/json');
      });
    });

    describe('OAuth2 Authentication', () => {
      it('If collection auth is OAuth2 with client credentials grant type', async () => {
        collection.root.request.auth = {
          mode: 'oauth2',
          oauth2: {
            grantType: 'client_credentials',
            accessTokenUrl: 'https://auth.example.com/token',
            clientId: 'test_client_id',
            clientSecret: 'test_client_secret',
            scope: 'read write',
            credentialsPlacement: 'header',
            tokenPlacement: 'header',
            tokenHeaderPrefix: 'Bearer',
            tokenQueryKey: 'access_token'
          }
        };

        const result = await prepareRequest(item, collection);

        expect(result.oauth2).toBeDefined();
        expect(result.oauth2.grantType).toBe('client_credentials');
        expect(result.oauth2.accessTokenUrl).toBe('https://auth.example.com/token');
        expect(result.oauth2.clientId).toBe('test_client_id');
        expect(result.oauth2.clientSecret).toBe('test_client_secret');
        expect(result.oauth2.scope).toBe('read write');
        expect(result.oauth2.credentialsPlacement).toBe('header');
        expect(result.oauth2.tokenPlacement).toBe('header');
        expect(result.oauth2.tokenHeaderPrefix).toBe('Bearer');
        expect(result.oauth2.tokenQueryKey).toBe('access_token');
      });

      it('If collection auth is OAuth2 with password grant type', async () => {
        collection.root.request.auth = {
          mode: 'oauth2',
          oauth2: {
            grantType: 'password',
            accessTokenUrl: 'https://auth.example.com/token',
            username: 'test_user',
            password: 'test_password',
            clientId: 'test_client_id',
            clientSecret: 'test_client_secret',
            scope: 'read write',
            credentialsPlacement: 'body',
            tokenPlacement: 'url',
            tokenHeaderPrefix: 'Bearer',
            tokenQueryKey: 'access_token'
          }
        };

        const result = await prepareRequest(item, collection);

        expect(result.oauth2).toBeDefined();
        expect(result.oauth2.grantType).toBe('password');
        expect(result.oauth2.accessTokenUrl).toBe('https://auth.example.com/token');
        expect(result.oauth2.username).toBe('test_user');
        expect(result.oauth2.password).toBe('test_password');
        expect(result.oauth2.clientId).toBe('test_client_id');
        expect(result.oauth2.clientSecret).toBe('test_client_secret');
        expect(result.oauth2.scope).toBe('read write');
        expect(result.oauth2.credentialsPlacement).toBe('body');
        expect(result.oauth2.tokenPlacement).toBe('url');
        expect(result.oauth2.tokenHeaderPrefix).toBe('Bearer');
        expect(result.oauth2.tokenQueryKey).toBe('access_token');
      });
    });

    describe('AWS v4 Authentication', () => {
      it('If collection auth is AWS v4', async () => {
        collection.root.request.auth = {
          mode: 'awsv4',
          awsv4: {
            accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
            secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
            sessionToken: 'session-token',
            service: 's3',
            region: 'us-west-2',
            profileName: 'default'
          }
        };

        const result = await prepareRequest(item, collection);
        const expected = {
          accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
          secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          sessionToken: 'session-token',
          service: 's3',
          region: 'us-west-2',
          profileName: 'default'
        };
        expect(result.awsv4config).toEqual(expected);
      });
    });

    describe('NTLM Authentication', () => {
      it('If collection auth is NTLM', async () => {
        collection.root.request.auth = {
          mode: 'ntlm',
          ntlm: {
            username: 'testUser',
            password: 'testPass123',
            domain: 'testDomain'
          }
        };

        const result = await prepareRequest(item, collection);
        const expected = {
          username: 'testUser',
          password: 'testPass123',
          domain: 'testDomain'
        };
        expect(result.ntlmConfig).toEqual(expected);
      });
    });

    describe('WSSE Authentication', () => {
      it('If collection auth is WSSE', async () => {
        collection.root.request.auth = {
          mode: 'wsse',
          wsse: {
            username: 'testUser',
            password: 'testPass123'
          }
        };

        const result = await prepareRequest(item, collection);
        expect(result.headers).toHaveProperty('X-WSSE');
        expect(result.headers['X-WSSE']).toContain('UsernameToken Username="testUser"');
        expect(result.headers['X-WSSE']).toContain('PasswordDigest="');
        expect(result.headers['X-WSSE']).toContain('Nonce="');
        expect(result.headers['X-WSSE']).toContain('Created="');
      });
    });

    describe('Digest Authentication', () => {
      it('If collection auth is digest auth', async () => {
        collection.root.request.auth = {
          mode: 'digest',
          digest: {
            username: 'testUser',
            password: 'testPass123'
          }
        };

        const result = await prepareRequest(item, collection);

        const expected = {
          username: 'testUser',
          password: 'testPass123'
        };
        expect(result.digestConfig).toEqual(expected);
      });
    });

    describe('No Authentication', () => {
      it('If request does not have auth configured', async () => {
        delete item.request.auth;
        let result;
        expect(() => {
          result = prepareRequest(item, collection);
        }).not.toThrow();
        expect(result).toBeDefined();
      });
    });
  });

  describe('Properly maps request-level auth', () => {
    let item;

    beforeEach(() => {
      item = {
        name: 'Test Request',
        type: 'http-request',
        request: {
          method: 'GET',
          headers: [],
          params: [],
          url: 'https://usebruno.com',
          auth: {
            mode: 'basic' // Will be overridden in each test
          },
          script: {
            req: 'console.log("Pre Request")',
            res: 'console.log("Post Response")'
          }
        }
      };
    });

    describe('API Key Authentication', () => {
      it('If request auth is apikey in header', async () => {
        item.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'header'
          }
        };

        const result = await prepareRequest(item);
        expect(result.headers).toHaveProperty('x-api-key', '{{apiKey}}');
        expect(result.apiKeyHeaderName).toEqual('x-api-key');
      });

      it('If request auth is apikey in header and request has existing headers', async () => {
        item.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'header'
          }
        };

        item.request.headers.push({ name: 'Content-Type', value: 'application/json', enabled: true });
        const result = await prepareRequest(item);
        expect(result.headers).toHaveProperty('Content-Type', 'application/json');
        expect(result.headers).toHaveProperty('x-api-key', '{{apiKey}}');
        expect(result.apiKeyHeaderName).toEqual('x-api-key');
      });

      it('If request auth is apikey in query parameters', async () => {
        item.request.auth = {
          mode: 'apikey',
          apikey: {
            key: 'x-api-key',
            value: '{{apiKey}}',
            placement: 'queryparams'
          }
        };

        const urlObj = new URL(item.request.url);
        urlObj.searchParams.set(item.request.auth.apikey.key, item.request.auth.apikey.value);

        const expected = urlObj.toString();
        const result = await prepareRequest(item);
        expect(result.url).toEqual(expected);
        expect(result.apiKeyHeaderName).toBeUndefined();
      });
    });

    describe('Basic Authentication', () => {
      it('If request auth is basic auth', async () => {
        item.request.auth = {
          mode: 'basic',
          basic: {
            username: 'testUser',
            password: 'testPass123'
          }
        };

        const result = await prepareRequest(item);
        const expected = { username: 'testUser', password: 'testPass123' };
        expect(result.basicAuth).toEqual(expected);
      });
    });

    describe('Bearer Token Authentication', () => {
      it('If request auth is bearer token', async () => {
        item.request.auth = {
          mode: 'bearer',
          bearer: {
            token: 'token123'
          }
        };

        const result = await prepareRequest(item);
        expect(result.headers).toHaveProperty('Authorization', 'Bearer token123');
      });

      it('If request auth is bearer token and request has existing headers', async () => {
        item.request.auth = {
          mode: 'bearer',
          bearer: {
            token: 'token123'
          }
        };

        item.request.headers.push({ name: 'Content-Type', value: 'application/json', enabled: true });

        const result = await prepareRequest(item);
        expect(result.headers).toHaveProperty('Authorization', 'Bearer token123');
        expect(result.headers).toHaveProperty('Content-Type', 'application/json');
      });
    });

    describe('AWS v4 Authentication', () => {
      it('If request auth is AWS v4', async () => {
        item.request.auth = {
          mode: 'awsv4',
          awsv4: {
            accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
            secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
            sessionToken: 'request-session-token',
            service: 'dynamodb',
            region: 'us-east-1',
            profileName: 'dev'
          }
        };

        const result = await prepareRequest(item);
        const expected = {
          accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
          secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
          sessionToken: 'request-session-token',
          service: 'dynamodb',
          region: 'us-east-1',
          profileName: 'dev'
        };
        expect(result.awsv4config).toEqual(expected);
      });
    });

    describe('NTLM Authentication', () => {
      it('If request auth is NTLM', async () => {
        item.request.auth = {
          mode: 'ntlm',
          ntlm: {
            username: 'testUser',
            password: 'testPass123',
            domain: 'testDomain'
          }
        };

        const result = await prepareRequest(item);
        const expected = {
          username: 'testUser',
          password: 'testPass123',
          domain: 'testDomain'
        };
        expect(result.ntlmConfig).toEqual(expected);
      });
    });

    describe('WSSE Authentication', () => {
      it('If request auth is WSSE', async () => {
        item.request.auth = {
          mode: 'wsse',
          wsse: {
            username: 'requestUser',
            password: 'requestPass'
          }
        };

        const result = await prepareRequest(item);
        expect(result.headers).toHaveProperty('X-WSSE');
        expect(result.headers['X-WSSE']).toContain('UsernameToken Username="requestUser"');
        expect(result.headers['X-WSSE']).toContain('PasswordDigest="');
        expect(result.headers['X-WSSE']).toContain('Nonce="');
        expect(result.headers['X-WSSE']).toContain('Created="');
      });
    });

    describe('Digest Authentication', () => {
      it('If request auth is digest auth', async () => {
        item.request.auth = {
          mode: 'digest',
          digest: {
            username: 'requestUser',
            password: 'requestPass123'
          }
        };

        const result = await prepareRequest(item);
        const expected = {
          username: 'requestUser',
          password: 'requestPass123'
        };
        expect(result.digestConfig).toEqual(expected);
      });
    });
  });

  describe('Request file body mode', () => {
    let readFileSyncSpy;
    let createReadStreamSpy;

    beforeEach(() => {
      readFileSyncSpy = jest.spyOn(fs, 'readFileSync');
      createReadStreamSpy = jest.spyOn(fs, 'createReadStream');
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should use readFileSync to read small files', async () => {
      const fileContent = Buffer.from('small file content');
      filesystemUtils.isLargeFile.mockReturnValue(false);
      readFileSyncSpy.mockReturnValue(fileContent);

      const item = {
        name: 'File Request',
        type: 'http-request',
        request: {
          method: 'POST',
          headers: [],
          params: [],
          url: 'https://example.com/upload',
          body: {
            mode: 'file',
            file: [{
              contentType: 'text/plain',
              filePath: '/path/to/file.txt',
              selected: true
            }]
          }
        }
      };

      const result = await prepareRequest(item);

      expect(result.data).toBe(fileContent);
      expect(readFileSyncSpy).toHaveBeenCalled();
      expect(createReadStreamSpy).not.toHaveBeenCalled();
    });

    it('should use createReadStream to read large files', async () => {
      const mockStream = { pipe: jest.fn() };
      filesystemUtils.isLargeFile.mockReturnValue(true);
      createReadStreamSpy.mockReturnValue(mockStream);

      const item = {
        name: 'File Request',
        type: 'http-request',
        request: {
          method: 'POST',
          headers: [],
          params: [],
          url: 'https://example.com/upload',
          body: {
            mode: 'file',
            file: [{
              contentType: 'application/octet-stream',
              filePath: '/path/to/large-file.bin',
              selected: true
            }]
          }
        }
      };

      const result = await prepareRequest(item);

      expect(result.data).toBe(mockStream);
      expect(createReadStreamSpy).toHaveBeenCalled();
      expect(readFileSyncSpy).not.toHaveBeenCalled();
    });
  });

  describe('File body paths', () => {
    const usePathFlavour = ({ sep, join, isAbsolute, basename }) => {
      jest.replaceProperty(path, 'sep', sep);
      jest.spyOn(path, 'join').mockImplementation(join);
      jest.spyOn(path, 'isAbsolute').mockImplementation(isAbsolute);
      jest.spyOn(path, 'basename').mockImplementation(basename);
    };

    const fileBodyItem = (filePath) => ({
      request: {
        method: 'POST',
        url: 'https://example.com/upload',
        headers: [],
        params: [],
        body: { mode: 'file', file: [{ filePath, contentType: 'text/plain', selected: true }] }
      }
    });

    beforeEach(() => {
      jest.spyOn(fs, 'readFileSync').mockReturnValue(Buffer.from('content'));
      jest.spyOn(fs, 'createReadStream').mockReturnValue({ pipe: jest.fn() });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each([
      ['small', false, 'readFileSync'],
      ['large', true, 'createReadStream']
    ])('resolves a Windows-style relative path on POSIX for a %s file', async (_size, isLarge, readMethod) => {
      filesystemUtils.isLargeFile.mockReturnValue(isLarge);
      usePathFlavour(path.posix);

      await prepareRequest(fileBodyItem('files\\nested\\a.txt'), { pathname: '/collection' });

      expect(fs[readMethod]).toHaveBeenCalledWith('/collection/files/nested/a.txt');
    });

    it('leaves a network share path unchanged on Windows', async () => {
      filesystemUtils.isLargeFile.mockReturnValue(false);
      usePathFlavour(path.win32);

      await prepareRequest(fileBodyItem('\\\\server\\share\\a.txt'), { pathname: 'C:\\collection' });

      expect(fs.readFileSync).toHaveBeenCalledWith('\\\\server\\share\\a.txt');
    });
  });

  describe('Multipart form body mode', () => {
    const multipartRequest = (headers) => ({
      request: {
        method: 'POST',
        url: 'https://example.com/upload',
        headers,
        params: [],
        body: {
          mode: 'multipartForm',
          multipartForm: [{ name: 'name', value: 'John Doe', type: 'text', enabled: true }]
        }
      }
    });

    it('sets Content-Type to multipart/form-data when the request has none', async () => {
      const result = await prepareRequest(multipartRequest([]));

      expect(result.headers['content-type']).toBe('multipart/form-data');
    });

    it.each([
      'multipart/form-data; boundary=custom',
      'multipart/mixed'
    ])('keeps the user Content-Type "%s"', async (contentType) => {
      const item = multipartRequest([{ name: 'content-type', value: contentType, enabled: true }]);

      const result = await prepareRequest(item);

      expect(result.headers['content-type']).toBe(contentType);
    });

    it('does not add a second Content-Type header when the user header differs in case', async () => {
      const item = multipartRequest([{ name: 'Content-Type', value: 'multipart/form-data; boundary=custom', enabled: true }]);

      const result = await prepareRequest(item);

      const contentTypeHeaderNames = Object.keys(result.headers).filter((name) => name.toLowerCase() === 'content-type');
      expect(contentTypeHeaderNames).toEqual(['Content-Type']);
    });
  });

  describe('Header filtering', () => {
    it('skips headers with empty name', async () => {
      const item = {
        request: {
          method: 'GET',
          url: 'https://example.com',
          headers: [
            { name: '', value: 'ghost', enabled: true },
            { name: 'X-Valid', value: 'yes', enabled: true }
          ]
        }
      };
      const result = await prepareRequest(item);
      expect(result.headers).not.toHaveProperty('');
      expect(result.headers).toHaveProperty('X-Valid', 'yes');
    });

    it('skips disabled headers regardless of name', async () => {
      const item = {
        request: {
          method: 'GET',
          url: 'https://example.com',
          headers: [
            { name: 'X-Disabled', value: 'nope', enabled: false },
            { name: 'X-Enabled', value: 'yes', enabled: true }
          ]
        }
      };
      const result = await prepareRequest(item);
      expect(result.headers).not.toHaveProperty('X-Disabled');
      expect(result.headers).toHaveProperty('X-Enabled', 'yes');
    });

    it('includes all valid enabled headers', async () => {
      const item = {
        request: {
          method: 'GET',
          url: 'https://example.com',
          headers: [
            { name: 'X-One', value: '1', enabled: true },
            { name: 'X-Two', value: '2', enabled: true }
          ]
        }
      };
      const result = await prepareRequest(item);
      expect(result.headers).toHaveProperty('X-One', '1');
      expect(result.headers).toHaveProperty('X-Two', '2');
    });

    it('produces no headers when all have empty names', async () => {
      const item = {
        request: {
          method: 'GET',
          url: 'https://example.com',
          headers: [
            { name: '', value: '', enabled: true },
            { name: '', value: 'some-value', enabled: true }
          ]
        }
      };
      const result = await prepareRequest(item);
      expect(Object.keys(result.headers).filter((k) => k === '')).toHaveLength(0);
    });
  });

  describe('Effective tags', () => {
    // prepareRequest resolves tags against the tree, so the item must be reachable in collection.items
    const httpRequest = (pathname, tags) => ({
      type: 'http-request',
      name: pathname.split('/').pop(),
      pathname: `/collection/${pathname}.bru`,
      ...(tags !== undefined ? { tags } : {}),
      request: {
        method: 'GET',
        url: 'https://example.com',
        headers: [],
        params: [],
        script: {},
        vars: {}
      }
    });

    const folder = (pathname, tags, items) => ({
      type: 'folder',
      name: pathname.split('/').pop(),
      pathname: `/collection/${pathname}`,
      root: { meta: { name: pathname.split('/').pop(), tags } },
      items
    });

    const collectionWith = (items) => ({ pathname: '/collection', root: {}, items });

    it('carries the request own tags when it sits at the collection root', async () => {
      const item = httpRequest('login', ['smoke', 'fast']);
      const result = await prepareRequest(item, collectionWith([item]));

      expect(result.tags).toEqual(['smoke', 'fast']);
    });

    it('is an empty list when neither request nor folders carry tags', async () => {
      const item = httpRequest('login');
      const result = await prepareRequest(item, collectionWith([item]));

      expect(result.tags).toEqual([]);
    });

    it('inherits the tags of the folder holding the request', async () => {
      const item = httpRequest('auth/login', ['smoke']);
      const result = await prepareRequest(item, collectionWith([folder('auth', ['auth'], [item])]));

      expect(result.tags).toEqual(['smoke', 'auth']);
    });

    it('accumulates tags from every folder above the request', async () => {
      const item = httpRequest('api/v2/users', ['smoke']);
      const collection = collectionWith([folder('api', ['api'], [folder('api/v2', ['v2'], [item])])]);

      const result = await prepareRequest(item, collection);

      expect(result.tags).toEqual(['smoke', 'api', 'v2']);
    });

    it('does not pick up tags from a sibling folder', async () => {
      const item = httpRequest('auth/login');
      const collection = collectionWith([
        folder('auth', ['auth'], [item]),
        folder('billing', ['billing'], [httpRequest('billing/invoice')])
      ]);

      const result = await prepareRequest(item, collection);

      expect(result.tags).toEqual(['auth']);
    });

    it('de-duplicates a tag the request repeats from its folder', async () => {
      const item = httpRequest('auth/login', ['smoke']);
      const collection = collectionWith([folder('auth', ['auth', 'smoke'], [item])]);

      const result = await prepareRequest(item, collection);

      expect(result.tags).toEqual(['smoke', 'auth']);
    });

    it('normalizes malformed tags on the request and its folders', async () => {
      const item = httpRequest('auth/login', [' smoke ', 'smoke', 42, null]);
      const collection = collectionWith([folder('auth', ['  auth  ', '', undefined], [item])]);

      const result = await prepareRequest(item, collection);

      expect(result.tags).toEqual(['smoke', 'auth']);
    });
  });

  describe('GraphQL request', () => {
    it('keeps variables as string for interpolation', async () => {
      const item = {
        request: {
          method: 'POST',
          headers: [],
          params: [],
          url: 'https://example.com',
          body: {
            mode: 'graphql',
            graphql: {
              query: 'query { x }',
              variables: '{"apiPermissions": {{permissionsJSON}}}'
            }
          }
        }
      };
      const result = await prepareRequest(item);
      expect(result.mode).toBe('graphql');
      expect(result.data).toMatchObject({ query: 'query { x }' });
      expect(typeof result.data.variables).toBe('string');
      expect(result.data.variables).toBe('{"apiPermissions": {{permissionsJSON}}}');
    });

    it('defaults variables to "{}" when missing', async () => {
      const item = {
        request: {
          method: 'POST',
          headers: [],
          params: [],
          url: 'https://example.com',
          body: {
            mode: 'graphql',
            graphql: {
              query: 'query { x }',
              variables: undefined
            }
          }
        }
      };
      const result = await prepareRequest(item);
      expect(typeof result.data.variables).toBe('string');
      expect(result.data.variables).toBe('{}');
    });
  });
});
