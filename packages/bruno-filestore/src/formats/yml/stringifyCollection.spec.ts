import stringifyCollection from './stringifyCollection';
import parseCollection from './parseCollection';
import yaml from 'js-yaml';

// Typed collection-root vars serialize to OC's `{ type, data }` struct.
// `dataType: 'string'` is the implicit default and stays a raw string.

describe('stringifyCollection — typed request.variables', () => {
  it('round-trips typed values and omits a typed struct for the implicit string default', () => {
    const collectionRoot = {
      meta: null,
      request: {
        headers: [],
        auth: { mode: 'none' },
        script: { req: null, res: null },
        tests: null,
        vars: {
          req: [
            { uid: 'v1', name: 'count', value: 42, enabled: true, dataType: 'number' },
            { uid: 'v2', name: 'enabled', value: true, enabled: true, dataType: 'boolean' },
            { uid: 'v3', name: 'config', value: { a: 1 }, enabled: true, dataType: 'object' },
            { uid: 'v4', name: 'greeting', value: 'hi', enabled: true, dataType: 'string' },
            { uid: 'v5', name: 'plain', value: 'hello', enabled: true }
          ],
          res: []
        }
      },
      docs: null
    } as any;

    const brunoConfig = { name: 'c' };

    const yml = stringifyCollection(collectionRoot, brunoConfig);

    // `type: string` is never written out.
    expect(yml).not.toMatch(/type:\s*string/);

    const { collectionRoot: reparsed } = parseCollection(yml);
    const reqVars = reparsed.request!.vars!.req!;

    expect(reqVars).toHaveLength(5);
    expect(reqVars[0]).toMatchObject({ name: 'count', value: 42, dataType: 'number' });
    expect(reqVars[1]).toMatchObject({ name: 'enabled', value: true, dataType: 'boolean' });
    expect(reqVars[2]).toMatchObject({ name: 'config', value: { a: 1 }, dataType: 'object' });
    expect(reqVars[3]).toMatchObject({ name: 'greeting', value: 'hi' });
    expect(reqVars[3].dataType).toBeUndefined();
    expect(reqVars[4]).toMatchObject({ name: 'plain', value: 'hello' });
    expect(reqVars[4].dataType).toBeUndefined();
  });
});

describe('stringifyCollection — script execution flow', () => {
  const baseRoot = {
    meta: null,
    request: { headers: [], auth: { mode: 'none' }, script: { req: null, res: null }, tests: null, vars: { req: [], res: [] } },
    docs: null
  } as any;

  it('round-trips flow: sequential through the bruno extension', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', scripts: { flow: 'sequential' } });
    expect(yml).toMatch(/flow:\s*sequential/);
    expect(parseCollection(yml).brunoConfig.scripts?.flow).toBe('sequential');
  });

  it('round-trips flow: sandwich through the bruno extension', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', scripts: { flow: 'sandwich' } });
    expect(parseCollection(yml).brunoConfig.scripts?.flow).toBe('sandwich');
  });

  it('writes no flow when the collection has none', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c' });
    expect(yml).not.toMatch(/flow:/);
    expect(parseCollection(yml).brunoConfig.scripts?.flow).toBeUndefined();
  });

  it('drops an unrecognized flow value on write', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', scripts: { flow: 'parallel' } });
    expect(yml).not.toMatch(/flow:/);
  });

  it('preserves additionalContextRoots alongside a written flow value', () => {
    const yml = stringifyCollection(baseRoot, {
      name: 'c',
      scripts: { flow: 'sequential', additionalContextRoots: ['../libs'] }
    });
    const { brunoConfig } = parseCollection(yml);
    expect(brunoConfig.scripts?.flow).toBe('sequential');
    expect(brunoConfig.scripts?.additionalContextRoots).toEqual(['../libs']);
  });
});

describe('stringifyCollection — OpenAPI sync config', () => {
  const baseRoot = {
    meta: null,
    request: { headers: [], auth: { mode: 'none' }, script: { req: null, res: null }, tests: null, vars: { req: [], res: [] } },
    docs: null
  } as any;
  const syncConfig = { sourceUrl: '../specs/openapi.yaml', groupBy: 'tags', autoCheck: true, autoCheckInterval: 5 };

  it.each(['request', 'collection'])('round-trips authPlacement: %s', (authPlacement) => {
    const yml = stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, authPlacement }] });
    expect(yml).toMatch(new RegExp(`authPlacement:\\s*${authPlacement}`));
    expect(parseCollection(yml).brunoConfig.openapi).toEqual([{ ...syncConfig, authPlacement }]);
  });

  it('writes no authPlacement for a sync config that has none', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', openapi: [syncConfig] });
    expect(yml).not.toMatch(/authPlacement/);
    expect(parseCollection(yml).brunoConfig.openapi).toEqual([syncConfig]);
  });

  it('drops an unsupported authPlacement on write and on read', () => {
    expect(stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, authPlacement: true }] })).not.toMatch(/authPlacement/);

    const handEdited = stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, authPlacement: 'collection' }] })
      .replace(/authPlacement:\s*collection/, 'authPlacement: Collection');
    expect(parseCollection(handEdited).brunoConfig.openapi).toEqual([syncConfig]);
  });

  it.each(['summary', 'operationId', 'description', 'path'])('round-trips requestNameSource: %s', (requestNameSource) => {
    const yml = stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, requestNameSource }] });
    expect(yml).toMatch(new RegExp(`requestNameSource:\\s*${requestNameSource}`));
    expect(parseCollection(yml).brunoConfig.openapi).toEqual([{ ...syncConfig, requestNameSource }]);
  });

  it('drops an unsupported requestNameSource on write and on read', () => {
    expect(stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, requestNameSource: 'title' }] })).not.toMatch(/requestNameSource/);

    const handEdited = stringifyCollection(baseRoot, { name: 'c', openapi: [{ ...syncConfig, requestNameSource: 'path' }] })
      .replace(/requestNameSource:\s*path/, 'requestNameSource: title');
    expect(parseCollection(handEdited).brunoConfig.openapi).toEqual([syncConfig]);
  });
});

describe('stringifyCollection — client certificates', () => {
  const baseRoot = {
    meta: null,
    request: { headers: [], auth: { mode: 'none' }, script: { req: null, res: null }, tests: null, vars: { req: [], res: [] } },
    docs: null
  } as any;

  it('round-trips cert/pfx certificates', () => {
    const brunoConfig = {
      name: 'c',
      clientCertificates: {
        certs: [
          {
            domain: 'localhost',
            type: 'cert',
            certFilePath: './certs/client-cert.pem',
            keyFilePath: './certs/client-key.pem',
            passphrase: 'secret'
          },
          {
            domain: 'example.com',
            type: 'pfx',
            pfxFilePath: './certs/client.pfx',
            passphrase: ''
          }
        ]
      }
    };

    const yml = stringifyCollection(baseRoot, brunoConfig);
    const { brunoConfig: reparsed } = parseCollection(yml);

    expect(reparsed.clientCertificates.certs).toEqual([
      {
        domain: 'localhost',
        type: 'cert',
        certFilePath: './certs/client-cert.pem',
        keyFilePath: './certs/client-key.pem',
        passphrase: 'secret'
      },
      {
        domain: 'example.com',
        type: 'pfx',
        pfxFilePath: './certs/client.pfx',
        passphrase: ''
      }
    ]);
  });

  it('writes disabled: true for disabled certs and round-trips it', () => {
    const brunoConfig = {
      name: 'c',
      clientCertificates: {
        certs: [
          {
            domain: 'localhost',
            type: 'cert',
            certFilePath: './certs/client-cert.pem',
            keyFilePath: './certs/client-key.pem',
            passphrase: 'secret',
            disabled: true
          },
          {
            domain: 'example.com',
            type: 'pfx',
            pfxFilePath: './certs/client.pfx',
            passphrase: '',
            disabled: true
          }
        ]
      }
    };

    const yml = stringifyCollection(baseRoot, brunoConfig);

    expect(yml).toMatch(/disabled:\s*true/);

    const { brunoConfig: reparsed } = parseCollection(yml);
    expect(reparsed.clientCertificates.certs[0].disabled).toBe(true);
    expect(reparsed.clientCertificates.certs[1].disabled).toBe(true);
  });

  it('does not write disabled for enabled certs', () => {
    const brunoConfig = {
      name: 'c',
      clientCertificates: {
        certs: [
          {
            domain: 'example.com',
            type: 'pfx',
            pfxFilePath: './certs/client.pfx',
            passphrase: ''
          }
        ]
      }
    };

    const yml = stringifyCollection(baseRoot, brunoConfig);

    expect(yml).not.toMatch(/disabled:/);

    const { brunoConfig: reparsed } = parseCollection(yml);
    expect(reparsed.clientCertificates.certs[0]).not.toHaveProperty('disabled');
  });
});

describe('stringifyCollection — writing the collection version', () => {
  const baseRoot = {
    meta: null,
    request: { headers: [], auth: { mode: 'none' }, script: { req: null, res: null }, tests: null, vars: { req: [], res: [] } },
    docs: null
  } as any;

  it('writes the version as-is and reads back the same value', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', version: '2' });
    expect(yml).toMatch(/version:\s*['"]?2['"]?/);
    expect(parseCollection(yml).brunoConfig.version).toBe('2');
  });

  it('writes no version when the collection has none', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c' });
    expect(parseCollection(yml).brunoConfig.version).toBeUndefined();
  });

  it('accepts any version text — there is no check on the format', () => {
    // The version is free-form: users can set whatever they like. Each of these should be
    // saved and read back exactly the same, without changing the format or rejecting it.
    ['v1.0.0', '2', '1.2.3-beta', '2024.01.15', 'release-2024-Q3', 'anything-goes'].forEach((version) => {
      const yml = stringifyCollection(baseRoot, { name: 'c', version });
      expect(parseCollection(yml).brunoConfig.version).toBe(version);
    });
  });
});

describe('stringifyCollection — HTTP version (collection-level)', () => {
  const baseRoot = {};
  const rootWithHeader = {
    request: {
      headers: [{ uid: 'h1', name: 'x-team', value: 'api', enabled: true }],
      auth: { mode: 'none' },
      script: { req: null, res: null },
      tests: null,
      vars: { req: [], res: [] }
    }
  } as any;

  it('writes the http version to request.settings.http only', () => {
    const doc: any = yaml.load(stringifyCollection(baseRoot, { name: 'c', requestSettings: { http: { httpVersion: '2' } } }));
    expect(doc?.request?.settings).toEqual({ http: { httpVersion: '2' } });
    expect(doc?.extensions?.bruno?.http).toBeUndefined();
    expect(doc?.config?.http).toBeUndefined();
  });

  it('writes a separate graphql version to request.settings.graphql', () => {
    const doc: any = yaml.load(stringifyCollection(baseRoot, { name: 'c', requestSettings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } }));
    expect(doc.request.settings).toEqual({ http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } });
  });

  it('writes the graphql version even when the http version is inherited', () => {
    const doc: any = yaml.load(stringifyCollection(baseRoot, { name: 'c', requestSettings: { graphql: { httpVersion: '1.1' } } }));
    expect(doc.request.settings).toEqual({ graphql: { httpVersion: '1.1' } });
  });

  it('keeps the other request defaults next to the settings', () => {
    const doc: any = yaml.load(stringifyCollection(rootWithHeader, { name: 'c', requestSettings: { http: { httpVersion: '1.1' } } }));
    expect(doc.request.headers).toEqual([{ name: 'x-team', value: 'api' }]);
    expect(doc.request.settings.http.httpVersion).toBe('1.1');
  });

  it('writes no request block or settings when the collection has no version', () => {
    const doc: any = yaml.load(stringifyCollection(baseRoot, { name: 'c' }));
    expect(doc?.request).toBeUndefined();
    const { brunoConfig } = parseCollection(yaml.dump(doc));
    expect(brunoConfig.requestSettings).toBeUndefined();
  });

  it('round-trips every version value for http and graphql', () => {
    ['auto', '1.1', '2'].forEach((version) => {
      const { brunoConfig } = parseCollection(stringifyCollection(baseRoot, { name: 'c', requestSettings: { http: { httpVersion: version }, graphql: { httpVersion: version } } }));
      expect(brunoConfig.requestSettings?.http?.httpVersion).toBe(version);
      expect(brunoConfig.requestSettings?.graphql?.httpVersion).toBe(version);
    });
  });

  it('reads the two slots independently', () => {
    const yml = yaml.dump({
      opencollection: '1.0.0',
      info: { name: 'c' },
      request: { settings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } }
    });
    const { brunoConfig } = parseCollection(yml);
    expect(brunoConfig.requestSettings?.http?.httpVersion).toBe('2');
    expect(brunoConfig.requestSettings?.graphql?.httpVersion).toBe('1.1');
  });

  it('reads unquoted numbers', () => {
    const yml = 'opencollection: 1.0.0\ninfo:\n  name: c\nrequest:\n  settings:\n    http:\n      httpVersion: 2\n    graphql:\n      httpVersion: 1.1\n';
    expect(parseCollection(yml).brunoConfig.requestSettings).toEqual({ http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } });
  });

  it('writes "1.1" and "2" quoted so they stay strings', () => {
    const yml = stringifyCollection(baseRoot, { name: 'c', requestSettings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } });
    expect(yml).toContain('httpVersion: "2"');
    expect(yml).toContain('httpVersion: "1.1"');
  });

  it('treats an explicit inherit like a missing setting, and does not write it back', () => {
    const yml = yaml.dump({
      opencollection: '1.0.0',
      info: { name: 'c' },
      request: { settings: { http: { httpVersion: 'inherit' }, graphql: { httpVersion: 'inherit' } } }
    });
    const { brunoConfig, collectionRoot } = parseCollection(yml);
    expect(brunoConfig.requestSettings).toBeUndefined();
    const doc: any = yaml.load(stringifyCollection(collectionRoot, brunoConfig));
    expect(doc?.request?.settings).toBeUndefined();
  });

  it('leaves graphql unset (Inherit) when only the http slot is present', () => {
    const yml = yaml.dump({ opencollection: '1.0.0', info: { name: 'c' }, request: { settings: { http: { httpVersion: 'auto' } } } });
    const { brunoConfig } = parseCollection(yml);
    expect(brunoConfig.requestSettings?.http?.httpVersion).toBe('auto');
    expect(brunoConfig.requestSettings?.graphql).toBeUndefined();
  });
});

describe('stringifyCollection proxy target protocols', () => {
  const baseRoot = {
    meta: null,
    request: { headers: [], auth: { mode: 'none' }, script: { req: null, res: null }, tests: null, vars: { req: [], res: [] } },
    docs: null
  } as any;
  const configWith = (targetProtocols?: string[]) => ({
    name: 'c',
    proxy: {
      inherit: false,
      config: {
        protocol: 'http', hostname: 'proxy.example.com', port: 8080,
        auth: { username: '', password: '' }, bypassProxy: '',
        ...(targetProtocols ? { targetProtocols } : {})
      }
    }
  });

  it.each([[['http']], [['https']], [['http', 'https']]])('round trips target protocols %j through yml', (targetProtocols) => {
    const yml = stringifyCollection(baseRoot, configWith(targetProtocols));
    expect(parseCollection(yml).brunoConfig.proxy.config.targetProtocols).toEqual(targetProtocols);
  });

  it('defaults old yml without target protocols to both', () => {
    const yml = [
      'opencollection: "1.0.0"',
      'info:',
      '  name: c',
      'config:',
      '  proxy:',
      '    inherit: false',
      '    config:',
      '      protocol: http',
      '      hostname: proxy.example.com',
      '      port: 8080',
      '      auth:',
      '        username: ""',
      '        password: ""',
      '      bypassProxy: ""',
      ''
    ].join('\n');
    expect(parseCollection(yml).brunoConfig.proxy.config.targetProtocols).toEqual(['http', 'https']);
  });

  it('round trips target protocols through bruno.json collection config', () => {
    for (const targetProtocols of [['http'], ['https'], ['http', 'https']]) {
      const parsed = JSON.parse(JSON.stringify(configWith(targetProtocols)));
      expect(parsed.proxy.config.targetProtocols).toEqual(targetProtocols);
    }
    const oldConfig = JSON.parse(JSON.stringify(configWith()));
    expect(oldConfig.proxy.config.targetProtocols).toBeUndefined();
  });
});
