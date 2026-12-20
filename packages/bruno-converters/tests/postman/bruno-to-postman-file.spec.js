import brunoToPostman from '../../src/postman/bruno-to-postman';
import postmanToBruno from '../../src/postman/postman-to-bruno';

describe('Postman file body export', () => {
  const avatar = { filePath: 'files/avatar.png', contentType: 'image/png', selected: true };
  const unused = { filePath: 'unused.txt', contentType: 'text/plain', selected: false };

  const exportUpload = (file, headers = [], examples = []) => {
    const request = {
      method: 'PUT',
      url: 'https://example.com/avatar',
      headers,
      body: { mode: 'file', file }
    };
    return brunoToPostman({
      name: 'Uploads',
      items: [{ name: 'Upload', type: 'http-request', request, examples }]
    });
  };

  it('round-trips the selected file and exports its content type', async () => {
    const exported = exportUpload([unused, avatar]);
    const { request } = exported.item[0];
    expect(request.body).toEqual({ mode: 'file', file: { src: avatar.filePath } });
    expect(request.header).toContainEqual(expect.objectContaining({ key: 'Content-Type', value: 'image/png' }));

    const { collection } = await postmanToBruno(exported);
    expect(collection.items[0].request.body).toMatchObject({ mode: 'file', file: [avatar] });
  });

  it('does not export an unselected file or its content type', () => {
    const { request } = exportUpload([unused]).item[0];
    expect(request.body).toEqual({ mode: 'file', file: { src: null } });
    expect(request.header).toEqual([]);
  });

  it('exports an empty file picker when the file list is missing', () => {
    const { request } = exportUpload(undefined).item[0];
    expect(request.body).toEqual({ mode: 'file', file: { src: null } });
    expect(request.header).toEqual([]);
  });

  it('keeps an explicit content type without duplicating it', () => {
    const headers = [{ name: 'content-type', value: 'application/custom', enabled: true }];
    const { request } = exportUpload([avatar], headers).item[0];
    expect(request.header).toEqual([expect.objectContaining({ key: 'content-type', value: 'application/custom' })]);
  });

  it('preserves a disabled header without suppressing the file content type', () => {
    const headers = [{ name: 'Content-Type', value: 'text/plain', enabled: false }];
    const { request } = exportUpload([avatar], headers).item[0];
    expect(request.header).toEqual([
      expect.objectContaining({ value: 'text/plain', disabled: true }),
      expect.objectContaining({ key: 'Content-Type', value: 'image/png', disabled: false })
    ]);
  });

  it('uses a saved example file and its content type in originalRequest', () => {
    const file = { ...unused, selected: true };
    const examples = [{ name: 'Text', request: { url: 'https://example.com/text', body: { mode: 'file', file: [file] } } }];
    const { originalRequest } = exportUpload([avatar], [], examples).item[0].response[0];
    expect(originalRequest.body).toEqual({ mode: 'file', file: { src: file.filePath } });
    expect(originalRequest.header).toContainEqual(expect.objectContaining({ key: 'Content-Type', value: 'text/plain' }));
  });
});
