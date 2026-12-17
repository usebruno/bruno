import { readMultipleFiles } from './file-reader';

describe('environment file selection', () => {
  const originalIpcRenderer = window.ipcRenderer;

  afterEach(() => {
    window.ipcRenderer = originalIpcRenderer;
  });

  it('uses the filename for a native environment and keeps JSON files in the same batch', async () => {
    const source = 'vars {\n  host: localhost\n}';
    const variables = [{ name: 'host', value: 'localhost' }];
    const invoke = jest.fn().mockResolvedValue({ variables });
    window.ipcRenderer = { invoke };

    const { parsedFiles, invalidFiles } = await readMultipleFiles([
      new File([source], 'local.dev.BRU'),
      new File(['{"name":"QA","variables":[]}'], 'export.json')
    ]);

    expect(invalidFiles).toEqual([]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('renderer:parse-bru-environment', source);
    expect(parsedFiles.map((file) => file.content)).toEqual([
      { name: 'local.dev', variables },
      { name: 'QA', variables: [] }
    ]);
  });

  it('flags external secrets instead of silently importing an incomplete environment', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ variables: [], externalSecrets: { type: 'vault' } }) };

    const { parsedFiles, invalidFiles } = await readMultipleFiles([new File(['vars:externalsecrets:vault {}'], 'vault.bru')]);

    expect(parsedFiles).toEqual([]);
    expect(invalidFiles).toEqual([{ fileName: 'vault.bru', error: 'Importing external secret references is not supported' }]);
  });

  it('reports unsupported inputs without silently dropping annotations', async () => {
    const variables = [{ name: 'host', annotations: [{ name: 'custom' }] }];
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ variables }) };

    const { invalidFiles, parsedFiles } = await readMultipleFiles([
      new File(['vars {\n  @custom\n  host: localhost\n}'], 'custom.bru'),
      new File(['text'], 'notes.txt'),
      new File(['[]'], 'empty.json')
    ]);

    expect(invalidFiles.map((file) => file.fileName)).toEqual(['custom.bru', 'notes.txt']);
    expect(parsedFiles.map((file) => file.fileName)).toEqual(['empty.json']);
  });

  it('skips oversized native files before reading or sending them', async () => {
    window.ipcRenderer = { invoke: jest.fn() };
    const file = { name: 'large.bru', size: 5 * 1024 * 1024 + 1 };

    const { invalidFiles } = await readMultipleFiles([file]);

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(invalidFiles[0].error).toContain('5 MB');
  });

  it('isolates invalid native files without displaying their contents', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockRejectedValue(new Error('private file contents')) };

    const { parsedFiles, invalidFiles } = await readMultipleFiles([
      new File(['meta {\n  name: Request\n}'], 'request.bru'),
      new File(['{"name":"QA","variables":[]}'], 'export.json')
    ]);

    expect(invalidFiles).toEqual([{ fileName: 'request.bru', error: 'Unable to parse Bruno environment' }]);
    expect(parsedFiles.map((file) => file.fileName)).toEqual(['export.json']);
  });
});
