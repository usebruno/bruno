import { execFileSync } from 'child_process';
import { generateSnippet } from './snippet-generator';
import { pythonLiteralRepresentation } from './python-literal';

const pythonLanguage = { target: 'python', client: 'requests' };

const collection = {
  root: { request: { auth: { mode: 'none' }, headers: [] } },
  globalEnvironmentVariables: {},
  runtimeVariables: {},
  processEnvVariables: {}
};

const makeItem = (json, mode = 'json') => ({
  uid: 'req-1',
  name: 'python body',
  type: 'http-request',
  request: {
    method: 'POST',
    url: 'https://example.com/',
    headers: [{ uid: 'h1', name: 'Content-Type', value: 'application/json', enabled: true }],
    body: { mode, json },
    auth: { mode: 'none' },
    params: [],
    vars: { req: [] }
  }
});

const generate = (json) => generateSnippet({
  language: pythonLanguage,
  item: makeItem(json),
  collection,
  shouldInterpolate: false
});

// Runs the generated snippet's payload assignment in Python and returns the payload as JSON.
const payloadAsJson = (snippet) => {
  const script = [
    'import ast, json, sys',
    'src = sys.stdin.read()',
    'tree = ast.parse(src)',
    'assign = [n for n in tree.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "payload"][0]',
    'print(json.dumps(ast.literal_eval(assign.value)))'
  ].join('\n');
  return JSON.parse(execFileSync('python3', ['-c', script], { input: snippet, encoding: 'utf8' }));
};

describe('Generate Code - Python Requests JSON body escaping (#4891)', () => {
  it('escapes line breaks inside JSON string values', async () => {
    const body = { q: '\n\n' };
    const snippet = await generate(JSON.stringify(body));

    expect(snippet).toContain('payload = { "q": "\\n\\n" }');
    expect(payloadAsJson(snippet)).toEqual(body);
  });

  it('escapes backslashes and tabs and quotes in keys', async () => {
    const body = {
      'back\\slash': 'C:\\Users\\naz',
      'tabbed': 'a\tb',
      'quote"key': 'say "hi"',
      'nested': [{ 'k\\': 'line1\nline2' }]
    };
    const snippet = await generate(JSON.stringify(body));

    expect(payloadAsJson(snippet)).toEqual(body);
  });

  it('keeps the existing layout for bodies without special characters', async () => {
    const snippet = await generate(JSON.stringify({ name: 'Bruno', count: 2, ok: true, none: null, tags: ['a', 'b'] }));

    expect(snippet).toContain([
      'payload = {',
      '    "name": "Bruno",',
      '    "count": 2,',
      '    "ok": True,',
      '    "none": None,',
      '    "tags": ["a", "b"]',
      '}'
    ].join('\n'));
    expect(payloadAsJson(snippet)).toEqual({ name: 'Bruno', count: 2, ok: true, none: null, tags: ['a', 'b'] });
  });

  it('does not change snippets for other languages', async () => {
    const snippet = await generateSnippet({
      language: { target: 'python', client: 'python3' },
      item: makeItem(JSON.stringify({ q: '\n' })),
      collection,
      shouldInterpolate: false
    });

    expect(snippet).toContain('http.client');
    expect(snippet).toContain('payload = ');
  });
});

describe('pythonLiteralRepresentation', () => {
  const opts = { indent: '    ', pretty: true };

  it('escapes control characters', () => {
    expect(pythonLiteralRepresentation({ a: 'x\u0001y' }, opts)).toBe('{ "a": "x\\x01y" }');
  });
});
