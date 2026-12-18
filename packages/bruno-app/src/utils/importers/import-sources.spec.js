import { callIpc } from 'utils/common/ipc';
import { fetchAndValidateApiSpecFromUrl } from './common';
import { readImportableFiles, readImportFiles, readImportText } from './import-sources';
import { parseSpecInWorker } from 'workers/openapi';

jest.mock('utils/common/ipc', () => ({ callIpc: jest.fn() }));
jest.mock('./common', () => ({ ...jest.requireActual('./common'), fetchAndValidateApiSpecFromUrl: jest.fn() }));
jest.mock('workers/openapi', () => ({ parseSpecInWorker: jest.fn() }));

const openApi = { openapi: '3.0.0', info: { title: 'Orders', version: '1' }, paths: {} };
const swagger = { swagger: '2.0', info: { title: 'Orders', version: '1' }, paths: {} };
const postman = { info: { name: 'Orders', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [] };
const insomnia = { _type: 'export', __export_format: 4, resources: [] };
const openCollection = { opencollection: '1.0.0', info: { name: 'Orders' } };
const brunoExport = { version: '1', name: 'Orders', items: [] };
const wsdl = '<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"><wsdl:types/></wsdl:definitions>';
const openApiYaml = 'openapi: 3.0.0\ninfo:\n  title: Orders\n  version: "1"\npaths: {}\n';
const workspace = { opencollection: '1.0.0', info: { name: 'Petstore', type: 'workspace' }, collections: [], specs: [], docs: '' };
const WORKSPACE_FILE = 'This is a Bruno workspace file, not a collection. Choose its folder to open the workspace.';
const zipKinds = (kinds) => callIpc.mockImplementation((channel) => Promise.resolve(
  (channel === 'renderer:is-bruno-workspace-zip' && kinds.includes('workspace'))
  || (channel === 'renderer:is-bruno-collection-zip' && kinds.includes('collection'))
));

const file = (name, content = '') => ({
  name,
  type: '',
  text: () => Promise.resolve(typeof content === 'string' ? content : JSON.stringify(content))
});

describe('import sources', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.ipcRenderer = { getFilePath: (picked) => `/files/${picked.name}` };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  describe('readImportFiles', () => {
    it('keeps the path and text of an OpenAPI file', async () => {
      const text = JSON.stringify(openApi);

      await expect(readImportFiles([file('openapi.json', text)])).resolves.toEqual({
        rawData: openApi,
        type: 'openapi',
        filePath: '/files/openapi.json',
        rawContent: text
      });
    });

    it('keeps the path of a WSDL file', async () => {
      await expect(readImportFiles([file('orders.wsdl', wsdl)])).resolves.toEqual({
        rawData: wsdl,
        type: 'wsdl',
        filePath: '/files/orders.wsdl'
      });
    });

    it.each([
      ['postman', postman],
      ['insomnia', insomnia],
      ['opencollection', openCollection]
    ])('recognises a %s file', async (type, data) => {
      await expect(readImportFiles([file('export.json', data)])).resolves.toEqual({ rawData: data, type });
    });

    it('says when a file is in no format it knows', async () => {
      await expect(readImportFiles([file('notes.json', { hello: 'world' })])).rejects.toThrow('Unsupported collection format');
    });

    it('recognises an OpenCollection export marked as bundled', async () => {
      const exported = { ...openCollection, bundled: true };

      await expect(readImportFiles([file('orders.yml', exported)])).resolves.toEqual({ rawData: exported, type: 'opencollection' });
    });

    it('treats a collection\'s own opencollection.yml like its bruno.json, as a file it cannot import', async () => {
      await expect(readImportFiles([file('opencollection.yml', { ...openCollection, bundled: false })])).rejects.toThrow('Unsupported collection format');
      await expect(readImportFiles([file('bruno.json', { version: '1', name: 'Orders', type: 'collection' })])).rejects.toThrow('Unsupported collection format');
    });

    it('skips a collection\'s own opencollection.yml when several files are picked', async () => {
      const result = await readImportFiles([file('orders.json', postman), file('opencollection.yml', { ...openCollection, bundled: false })]);

      expect(result).toMatchObject({ type: 'multiple', skippedFileNames: ['opencollection.yml'] });
    });

    it('says when a file holds nothing usable', async () => {
      await expect(readImportFiles([file('empty.json', 'null')])).rejects.toThrow('Failed to parse file content');
    });

    it('passes on a parse failure', async () => {
      await expect(readImportFiles([file('broken.json', '{ nope')])).rejects.toThrow('ensure it is valid JSON or YAML');
    });

    it('accepts a Bruno ZIP, whatever the case of its extension', async () => {
      zipKinds(['collection']);

      await expect(readImportFiles([file('Orders.ZIP')])).resolves.toEqual({
        rawData: { zipFilePath: '/files/Orders.ZIP', collectionName: 'Orders' },
        type: 'bruno-zip'
      });
      expect(callIpc).toHaveBeenCalledWith('renderer:is-bruno-collection-zip', '/files/Orders.ZIP');
    });

    it('refuses a ZIP that is not a Bruno collection', async () => {
      callIpc.mockResolvedValue(false);

      await expect(readImportFiles([file('other.zip')])).rejects.toThrow('The ZIP file is not a valid Bruno collection');
    });

    it('hands a workspace export ZIP over to the workspace import, before checking for a collection', async () => {
      zipKinds(['workspace', 'collection']);

      await expect(readImportFiles([file('Petstore.zip')])).resolves.toEqual({
        type: 'workspace-zip',
        file: { name: 'Petstore.zip', path: '/files/Petstore.zip' }
      });
      expect(callIpc).toHaveBeenCalledWith('renderer:is-bruno-workspace-zip', '/files/Petstore.zip');
      expect(callIpc).not.toHaveBeenCalledWith('renderer:is-bruno-collection-zip', expect.anything());
    });

    it.each([
      ['YAML', 'workspace.yml', 'opencollection: 1.0.0\ninfo:\n  name: Petstore\n  type: workspace\n'],
      ['JSON', 'workspace.json', JSON.stringify(workspace)]
    ])('says a %s workspace file is not a collection', async (_format, name, text) => {
      await expect(readImportFiles([file(name, text)])).rejects.toThrow(WORKSPACE_FILE);
    });

    it('skips a workspace file when several files are picked', async () => {
      const result = await readImportFiles([file('orders.json', postman), file('workspace.json', workspace)]);

      expect(result).toMatchObject({ type: 'multiple', skippedFileNames: ['workspace.json'] });
    });

    it('refuses a ZIP mixed with other files', async () => {
      await expect(readImportFiles([file('a.zip'), file('b.json', postman)])).rejects.toThrow('Cannot mix ZIP files');
    });

    it('refuses several ZIPs', async () => {
      await expect(readImportFiles([file('a.zip'), file('b.zip')])).rejects.toThrow('Multiple ZIP files selected');
    });

    it('collects the usable files when several are picked', async () => {
      const spec = file('openapi.json', openApi);
      const collection = file('postman.json', postman);

      const result = await readImportFiles([spec, file('notes.json', { hello: 'world' }), file('broken.json', '{ nope'), collection]);

      expect(result).toEqual({
        type: 'multiple',
        filesData: [
          { file: spec, data: openApi, type: 'openapi', filePath: '/files/openapi.json', rawContent: JSON.stringify(openApi), specText: JSON.stringify(openApi) },
          { file: collection, data: postman, type: 'postman', filePath: '/files/postman.json', rawContent: undefined }
        ],
        skippedFileNames: ['notes.json', 'broken.json']
      });
    });

    it('leaves out the text of a Swagger 2.0 file when several are picked', async () => {
      const result = await readImportFiles([file('swagger.json', swagger), file('postman.json', postman)]);

      expect(result.filesData[0]).toMatchObject({ type: 'openapi', rawContent: undefined });
    });

    it('says when none of several files can be used', async () => {
      await expect(readImportFiles([file('a.json', {}), file('b.json', {})])).rejects.toThrow('No valid collections found');
    });
  });

  describe('readImportText', () => {
    const url = 'https://example.com/openapi.yaml';

    it('fetches a URL and keeps where it came from', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: openApi, specType: 'openapi', rawContent: 'raw' });

      await expect(readImportText(`  ${url}  `)).resolves.toEqual({ rawData: openApi, type: 'openapi', sourceUrl: url, rawContent: 'raw' });
      expect(fetchAndValidateApiSpecFromUrl).toHaveBeenCalledWith({ url });
    });

    it.each([
      ['a malformed URL', 'http://'],
      ['a URL followed by more lines', `${url}\nhttps://example.com/other.yaml`]
    ])('refuses %s without fetching', async (_description, text) => {
      await expect(readImportText(text)).rejects.toThrow('Please enter a valid URL');
      expect(fetchAndValidateApiSpecFromUrl).not.toHaveBeenCalled();
    });

    it.each([
      ['the host cannot be found', 'getaddrinfo ENOTFOUND example.com', 'Could not find example.com. Check the address for a typo.'],
      ['the server answers with an error', 'Request failed with status code 404', 'example.com responded with 404.'],
      ['anything else goes wrong', 'socket hang up', 'Could not fetch a specification from example.com.']
    ])('says why the fetch failed when %s', async (_description, cause, message) => {
      fetchAndValidateApiSpecFromUrl.mockRejectedValue(new Error(`Failed to fetch API specification: ${cause}`));

      await expect(readImportText(url)).rejects.toThrow(message);
    });

    it('says when a fetched document is in no format it knows', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: { hello: 'world' }, specType: 'unknown', rawContent: 'raw' });

      await expect(readImportText(url)).rejects.toThrow('Unsupported collection format');
    });

    it('does not mistake a fetched web page for WSDL', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: '<html>definitions</html>', specType: 'unknown', rawContent: 'raw' });

      await expect(readImportText(url)).rejects.toThrow('Unsupported collection format');
    });

    it('says when a fetched document is empty', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: null, specType: 'unknown', rawContent: '~' });

      await expect(readImportText(url)).rejects.toThrow('Unsupported collection format');
    });

    it('says a fetched workspace file is not a collection', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: workspace, specType: 'unknown', rawContent: 'raw' });

      await expect(readImportText(url)).rejects.toThrow(WORKSPACE_FILE);
    });

    it('says pasted workspace text is not a collection', async () => {
      await expect(readImportText(JSON.stringify(workspace))).rejects.toThrow(WORKSPACE_FILE);
    });

    it('recognises a fetched OpenCollection document', async () => {
      fetchAndValidateApiSpecFromUrl.mockResolvedValue({ data: openCollection, specType: 'unknown', rawContent: 'raw' });

      await expect(readImportText(url)).resolves.toMatchObject({ type: 'opencollection', sourceUrl: url });
    });

    it.each([
      ['Postman JSON', JSON.stringify(postman), postman, 'postman'],
      ['OpenAPI YAML', openApiYaml, openApi, 'openapi'],
      ['Swagger 2.0 JSON', JSON.stringify(swagger), swagger, 'openapi'],
      ['Insomnia v4 JSON', JSON.stringify(insomnia), insomnia, 'insomnia'],
      ['Insomnia v5 YAML', 'type: collection.insomnia.rest/5.0\nname: Orders\ncollection: []\n', { type: 'collection.insomnia.rest/5.0', name: 'Orders', collection: [] }, 'insomnia'],
      ['OpenCollection YAML', 'opencollection: 1.0.0\ninfo:\n  name: Orders\n', openCollection, 'opencollection'],
      ['Bruno JSON', JSON.stringify(brunoExport), brunoExport, 'bruno']
    ])('reads raw %s text without fetching', async (_description, text, data, type) => {
      await expect(readImportText(`\n${text}\n`)).resolves.toEqual({ rawData: data, type });
      expect(fetchAndValidateApiSpecFromUrl).not.toHaveBeenCalled();
    });

    it.each([
      ['plain words', 'just some words'],
      ['broken YAML', 'info: [Orders'],
      ['JSON null', 'null']
    ])('says when raw text is not JSON or YAML: %s', async (_description, text) => {
      await expect(readImportText(text)).rejects.toThrow('Could not parse the text as JSON or YAML');
    });

    it('says when raw text is in no format it knows', async () => {
      await expect(readImportText('{"hello":"world"}')).rejects.toThrow('Unsupported collection format');
    });

    it('reads raw YAML whose every line is indented', async () => {
      const indentedYaml = openApiYaml.split('\n').map((line) => (line ? `  ${line}` : line)).join('\n');

      await expect(readImportText(`\n${indentedYaml}`)).resolves.toEqual({ rawData: openApi, type: 'openapi' });
    });

    it.each([
      ['on its own', wsdl],
      ['after an XML declaration and a comment', `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Orders -->\n${wsdl}`],
      ['after a style sheet instruction and a DOCTYPE', `<?xml version="1.0"?>\n<?xml-stylesheet href="wsdl.xsl"?>\n<!DOCTYPE definitions>\n${wsdl}`],
      ['without a namespace prefix', '<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"><types/></definitions>'],
      ['with an empty root', '<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"/>']
    ])('reads raw WSDL %s as text', async (_description, text) => {
      await expect(readImportText(`\n  ${text}\n`)).resolves.toEqual({ rawData: text, type: 'wsdl' });
      expect(fetchAndValidateApiSpecFromUrl).not.toHaveBeenCalled();
    });

    it.each([
      ['a web page', '<html><body>definitions</body></html>'],
      ['XML whose root is not definitions', '<?xml version="1.0"?>\n<catalog><definitions/></catalog>'],
      ['XML that names definitions only in a comment', '<!-- <definitions> -->\n<catalog/>'],
      ['XML whose root only starts with definitions', '<definitionsList/>'],
      ['XML with a definitions root under another prefix', '<w:definitions xmlns:w="http://schemas.xmlsoap.org/wsdl/"/>'],
      ['XML with a thousand comments before its root', `${'<!-- note -->'.repeat(1000)}<catalog/>`]
    ])('says when raw XML is %s, not WSDL', async (_description, text) => {
      await expect(readImportText(text)).rejects.toThrow('Unsupported collection format');
    });
  });

  describe('readImportableFiles', () => {
    const readFiles = (texts) => callIpc.mockImplementation((_channel, { path }) =>
      path in texts ? Promise.resolve(texts[path]) : Promise.reject(new Error(`${path} isn’t a file Bruno can import`)));

    it('reads one file by its path', async () => {
      const text = JSON.stringify(openApi);
      callIpc.mockResolvedValue(text);

      await expect(readImportableFiles([{ path: '/work/openapi.json', name: 'openapi.json' }])).resolves.toEqual({
        rawData: openApi,
        type: 'openapi',
        filePath: '/work/openapi.json',
        rawContent: text
      });
      expect(callIpc).toHaveBeenCalledWith('renderer:collection-search:read-importable-file', { path: '/work/openapi.json' });
    });

    it('reads a file with an upper case .JSON extension as JSON', async () => {
      callIpc.mockResolvedValue('{"openapi":"3.0.0","info":{"title":"A","title":"B","version":"1"},"paths":{}}');

      await expect(readImportableFiles([{ path: '/work/OPENAPI.JSON', name: 'OPENAPI.JSON' }])).resolves.toMatchObject({ type: 'openapi' });
    });

    it('keeps the path of one YAML file', async () => {
      callIpc.mockResolvedValue(openApiYaml);

      await expect(readImportableFiles([{ path: '/work/openapi.yaml', name: 'openapi.yaml' }])).resolves.toEqual({
        rawData: openApi,
        type: 'openapi',
        filePath: '/work/openapi.yaml',
        rawContent: openApiYaml
      });
    });

    it('hands a ZIP over by its path', async () => {
      zipKinds(['collection']);

      await expect(readImportableFiles([{ path: '/work/orders.zip', name: 'orders.zip' }])).resolves.toEqual({
        rawData: { zipFilePath: '/work/orders.zip', collectionName: 'orders' },
        type: 'bruno-zip'
      });
    });

    it('hands a workspace export ZIP found in a folder over to the workspace import', async () => {
      zipKinds(['workspace']);

      await expect(readImportableFiles([{ path: '/work/petstore.zip', name: 'petstore.zip' }])).resolves.toEqual({
        type: 'workspace-zip',
        file: { name: 'petstore.zip', path: '/work/petstore.zip' }
      });
    });

    it('reads several files by their paths and skips the ones it cannot use', async () => {
      readFiles({
        '/work/openapi.yaml': openApiYaml,
        '/work/orders.json': JSON.stringify(postman),
        '/work/notes.json': '{"hello":"world"}'
      });

      const result = await readImportableFiles([
        { path: '/work/openapi.yaml', name: 'openapi.yaml' },
        { path: '/work/notes.json', name: 'notes.json' },
        { path: '/work/gone.json', name: 'gone.json' },
        { path: '/work/orders.json', name: 'orders.json' }
      ]);

      expect(result).toEqual({
        type: 'multiple',
        filesData: [
          { file: { name: 'openapi.yaml', type: '' }, data: openApi, type: 'openapi', filePath: '/work/openapi.yaml', rawContent: openApiYaml, specText: openApiYaml },
          { file: { name: 'orders.json', type: 'application/json' }, data: postman, type: 'postman', filePath: '/work/orders.json', rawContent: undefined }
        ],
        skippedFileNames: ['notes.json', 'gone.json']
      });
    });

    it('says when none of several files can be used', async () => {
      readFiles({ '/work/a.json': '{}' });

      await expect(readImportableFiles([
        { path: '/work/a.json', name: 'a.json' },
        { path: '/work/b.json', name: 'b.json' }
      ])).rejects.toThrow('No valid collections found');
    });
  });

  describe('large spec files', () => {
    const largeText = `${openApiYaml}${' '.repeat(1024 * 1024)}`;

    beforeEach(() => {
      global.Worker = class {};
    });

    afterEach(() => {
      delete global.Worker;
    });

    it('parses an OpenAPI spec in a worker and keeps only a summary of it', async () => {
      const summary = { openapi: '3.0.0', info: { title: 'Orders' } };
      parseSpecInWorker.mockResolvedValue({ summary });

      await expect(readImportFiles([file('openapi.yaml', largeText)])).resolves.toEqual({
        rawData: summary,
        type: 'openapi',
        filePath: '/files/openapi.yaml',
        rawContent: largeText
      });
      expect(parseSpecInWorker).toHaveBeenCalledWith(largeText, false);
    });

    it('detects other formats from what the worker parsed', async () => {
      parseSpecInWorker.mockResolvedValue({ data: postman });

      await expect(readImportFiles([file('orders.json', largeText)])).resolves.toEqual({ rawData: postman, type: 'postman' });
      expect(parseSpecInWorker).toHaveBeenCalledWith(largeText, true);
    });

    it('reports a file the worker cannot parse', async () => {
      parseSpecInWorker.mockRejectedValue(new Error('bad indentation'));

      await expect(readImportFiles([file('openapi.yaml', largeText)])).rejects.toThrow('Failed to parse the file – ensure it is valid JSON or YAML');
    });

    it('tells the worker a file with an upper-case .JSON extension is JSON', async () => {
      parseSpecInWorker.mockResolvedValue({ data: postman });

      await readImportFiles([file('ORDERS.JSON', largeText)]);
      expect(parseSpecInWorker).toHaveBeenCalledWith(largeText, true);
    });

    it('parses the file in the calling thread when the worker cannot run', async () => {
      parseSpecInWorker.mockRejectedValue(Object.assign(new Error('failed to load'), { workerFailed: true }));

      await expect(readImportFiles([file('openapi.yaml', largeText)])).resolves.toMatchObject({ rawData: openApi, type: 'openapi' });
    });

    it('parses large files in a worker when several are picked', async () => {
      const summary = { openapi: '3.0.0', info: { title: 'Orders' } };
      parseSpecInWorker.mockResolvedValue({ summary });

      const result = await readImportFiles([file('openapi.yaml', largeText), file('postman.json', JSON.stringify(postman))]);

      expect(result.filesData[0]).toMatchObject({ data: summary, type: 'openapi', specText: largeText });
      expect(parseSpecInWorker).toHaveBeenCalledTimes(1);
    });

    it('parses small files without a worker', async () => {
      await expect(readImportFiles([file('openapi.yaml', openApiYaml)])).resolves.toMatchObject({ rawData: openApi, type: 'openapi' });
      expect(parseSpecInWorker).not.toHaveBeenCalled();
    });
  });
});
