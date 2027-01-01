const { flattenDataForDotNotation, parseDataFromRequest, parseDataFromResponse } = require('../../src/utils/common');
const FormData = require('form-data');

describe('parseDataFromResponse', () => {
  test('parses JSON strings without decoding the text a second time', () => {
    const response = {
      headers: { 'content-type': 'application/json; charset="iso-8859-1"' },
      data: '{"name":"café"}'
    };

    expect(parseDataFromResponse(response).data).toEqual({ name: 'café' });
  });

  test.each([
    'text/plain; charset=iso-8859-1',
    'text/plain; charset="iso-8859-1"',
    'text/plain; name="report; charset=utf-8"; Charset="iso-8859-1"'
  ])('decodes Latin-1 and preserves the original bytes for %s', (contentType) => {
    const bytes = Buffer.from('café', 'latin1');
    const { data, dataBuffer } = parseDataFromResponse({ headers: { 'content-type': contentType }, data: bytes });

    expect(data).toBe('café');
    expect(dataBuffer).toEqual(bytes);
  });

  test.each([undefined, 'invalid', 'text/plain; charset="unknown"', 'text/plain; x-charset=iso-8859-1'])(
    'falls back to UTF-8 for %s',
    (contentType) => {
      const { data } = parseDataFromResponse({ headers: { 'content-type': contentType }, data: Buffer.from('café') });
      expect(data).toBe('café');
    }
  );
});

describe('utils: flattenDataForDotNotation', () => {
  test('Flatten a simple object with dot notation', () => {
    const input = {
      person: {
        name: 'John',
        age: 30
      }
    };

    const expectedOutput = {
      'person.name': 'John',
      'person.age': 30
    };

    expect(flattenDataForDotNotation(input)).toEqual(expectedOutput);
  });

  test('Flatten an object with nested arrays', () => {
    const input = {
      users: [
        { name: 'Alice', age: 25 },
        { name: 'Bob', age: 28 }
      ]
    };

    const expectedOutput = {
      'users[0].name': 'Alice',
      'users[0].age': 25,
      'users[1].name': 'Bob',
      'users[1].age': 28
    };

    expect(flattenDataForDotNotation(input)).toEqual(expectedOutput);
  });

  test('Flatten an empty object', () => {
    const input = {};

    const expectedOutput = {};

    expect(flattenDataForDotNotation(input)).toEqual(expectedOutput);
  });

  test('Flatten an object with nested objects', () => {
    const input = {
      person: {
        name: 'Alice',
        address: {
          city: 'New York',
          zipcode: '10001'
        }
      }
    };

    const expectedOutput = {
      'person.name': 'Alice',
      'person.address.city': 'New York',
      'person.address.zipcode': '10001'
    };

    expect(flattenDataForDotNotation(input)).toEqual(expectedOutput);
  });

  test('Flatten an object with arrays of objects', () => {
    const input = {
      teams: [
        { name: 'Team A', members: ['Alice', 'Bob'] },
        { name: 'Team B', members: ['Charlie', 'David'] }
      ]
    };

    const expectedOutput = {
      'teams[0].name': 'Team A',
      'teams[0].members[0]': 'Alice',
      'teams[0].members[1]': 'Bob',
      'teams[1].name': 'Team B',
      'teams[1].members[0]': 'Charlie',
      'teams[1].members[1]': 'David'
    };

    expect(flattenDataForDotNotation(input)).toEqual(expectedOutput);
  });
});

describe('utils: parseDataFromRequest', () => {
  test.each(['iso-8859-1', '"iso-8859-1"'])('preserves request text with charset=%s', (charset) => {
    const request = {
      headers: { 'content-type': `text/plain; charset=${charset}` },
      data: 'café'
    };

    const { data, dataBuffer } = parseDataFromRequest(request);

    expect(data).toBe(request.data);
    expect(dataBuffer).toEqual(Buffer.from(request.data));
  });

  test('should format multipart FormData', () => {
    const formData = new FormData();
    formData._boundary = 'boundary123';
    const request = {
      data: formData,
      _originalMultipartData: [
        { name: 'description', type: 'text', value: 'dfv' },
        { name: 'file', type: 'file', value: ['Dumy.xml'] }
      ],
      headers: {}
    };

    const result = parseDataFromRequest(request);
    expect(result.data).toContain('name: description');
    expect(result.data).toContain('value: dfv');
    expect(result.data).toContain('value: [File: Dumy.xml]');
  });
});
