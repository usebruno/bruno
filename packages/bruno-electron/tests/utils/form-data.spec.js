const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const FormData = require('form-data');
const { createFormData, formatMultipartData } = require('../../src/utils/form-data');

describe('utils: formatMultipartData', () => {
  test('should format text field', () => {
    const data = [{ name: 'description', type: 'text', value: 'dfv' }];
    const result = formatMultipartData(data, 'boundary');

    expect(result).toContain('----boundary');
    expect(result).toContain('Content-Disposition: form-data');
    expect(result).toContain('name: description');
    expect(result).toContain('value: dfv');
    expect(result).toContain('----boundary--');
  });

  test('should format file field', () => {
    const data = [{ name: 'file', type: 'file', value: ['Dumy.xml'] }];
    const result = formatMultipartData(data, 'boundary');

    expect(result).toContain('name: file');
    expect(result).toContain('value: [File: Dumy.xml]');
  });

  test('should format multiple fields', () => {
    const data = [
      { name: 'description', type: 'text', value: 'dfv' },
      { name: 'file', type: 'file', value: ['Dumy.xml'] }
    ];
    const result = formatMultipartData(data, 'boundary');

    expect(result).toContain('name: description');
    expect(result).toContain('value: dfv');
    expect(result).toContain('name: file');
    expect(result).toContain('value: [File: Dumy.xml]');
  });

  test('should return empty string for invalid input', () => {
    expect(formatMultipartData([], 'boundary')).toBe('');
    expect(formatMultipartData(null, 'boundary')).toBe('');
  });

  test('should normalize boundary', () => {
    const data = [{ name: 'field', type: 'text', value: 'value' }];
    expect(formatMultipartData(data, '--boundary')).toContain('----boundary');
    expect(formatMultipartData(data, 'boundary--')).toContain('----boundary');
  });
});

describe('utils: createFormData file paths', () => {
  const usePathFlavour = ({ sep, join, isAbsolute, basename }) => {
    jest.replaceProperty(path, 'sep', sep);
    jest.spyOn(path, 'join').mockImplementation(join);
    jest.spyOn(path, 'isAbsolute').mockImplementation(isAbsolute);
    jest.spyOn(path, 'basename').mockImplementation(basename);
  };

  const openedPathFor = (filePath, collectionPath) => {
    createFormData([{ name: 'upload', type: 'file', value: [filePath] }], collectionPath);
    return fs.createReadStream.mock.calls[0][0];
  };

  beforeEach(() => {
    jest.spyOn(fs, 'createReadStream').mockImplementation(() => new PassThrough());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('should resolve a Windows-style relative path on POSIX', () => {
    usePathFlavour(path.posix);

    expect(openedPathFor('files\\nested\\a.txt', '/collection')).toBe('/collection/files/nested/a.txt');
  });

  test('should send only the file name of a Windows-style path on POSIX', () => {
    usePathFlavour(path.posix);
    const appendSpy = jest.spyOn(FormData.prototype, 'append');

    openedPathFor('files\\a.txt', '/collection');

    expect(appendSpy).toHaveBeenCalledWith('upload', expect.anything(), expect.objectContaining({ filename: 'a.txt' }));
  });

  test('should resolve a forward-slash relative path on Windows', () => {
    usePathFlavour(path.win32);

    expect(openedPathFor('files/a.txt', 'C:\\collection')).toBe('C:\\collection\\files\\a.txt');
  });

  test('should leave a network share path unchanged on Windows', () => {
    usePathFlavour(path.win32);

    expect(openedPathFor('\\\\server\\share\\a.txt', 'C:\\collection')).toBe('\\\\server\\share\\a.txt');
  });
});
