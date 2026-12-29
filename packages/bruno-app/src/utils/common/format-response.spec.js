import { formatResponse } from './index';

describe('formatResponse', () => {
  const createBase64Buffer = (content) => Buffer.from(content).toString('base64');
  const createLargeBase64Buffer = (data) => {
    // Create buffer from the actual data without modification
    const content = typeof data === 'string' ? data : JSON.stringify(data);
    return Buffer.from(content).toString('base64');
  };

  describe('invalid inputs', () => {
    it('should return empty string for invalid inputs', () => {
      const invalidCases = [
        [undefined, 'dGVzdA==', 'json'],
        [{ test: 'data' }, null, 'json'],
        [{ test: 'data' }, 'dGVzdA==', null],
        [undefined, undefined, undefined]
      ];

      invalidCases.forEach(([data, buffer, mode]) => {
        const result = formatResponse(data, buffer, mode);
        expect(result).toBe('');
        expect(typeof result).toBe('string');
      });
    });
  });

  describe('JSON mode', () => {
    it('should format JSON data with JSONPath filter', () => {
      const data = { users: [{ name: 'John' }, { name: 'Jane' }] };
      const dataBuffer = createBase64Buffer(JSON.stringify(data));
      const result = formatResponse(data, dataBuffer, 'application/json', '$.users[0].name');

      expect(result).toBe('[\n  "John"\n]');
      expect(typeof result).toBe('string');
    });

    it('should format normal sized JSON responses', () => {
      const data = { name: 'John', age: 30 };
      const dataBuffer = createBase64Buffer(JSON.stringify(data));
      const result = formatResponse(data, dataBuffer, 'application/json');

      expect(result).toBe('{\n  "name": "John",\n  "age": 30\n}');
      expect(typeof result).toBe('string');
    });

    it('should format normal sized JSON responses when data is already a JSON string', () => {
      const data = '{"name":"John","age":30}';
      const dataBuffer = createBase64Buffer(data); // Use data directly, not JSON.stringify(data)
      const result = formatResponse(data, dataBuffer, 'application/json');

      expect(result).toBe('{\n  "name": "John",\n  "age": 30\n}');
      expect(typeof result).toBe('string');
    });

    it('should preserve bigint value after JSON format', () => {
      const data = '{ "data": 1736184243098437392 }';
      const dataBuffer = createBase64Buffer(data);
      const result = formatResponse(data, dataBuffer, 'application/json');

      expect(result).toBe('{\n  "data": 1736184243098437392\n}');
      expect(typeof result).toBe('string');
    });

    it('should format large JSON responses without indentation', () => {
      // This test uses a custom threshold of 100 bytes to trigger large buffer behavior
      const data = {
        test: 'value',
        description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua',
        content: 'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat'
      };
      const buffer = createLargeBase64Buffer(data);
      const result = formatResponse(data, buffer, 'application/json', undefined, 100);

      // Since the data exceeds the 100 byte threshold, it should return unformatted JSON
      expect(result).toBe('{"test":"value","description":"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua","content":"Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat"}');
      expect(typeof result).toBe('string');
    });

    it('should return large JSON text unchanged', () => {
      const data = JSON.stringify({
        description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'
      });
      const result = formatResponse(data, createLargeBase64Buffer(data), 'application/json', undefined, 100);

      expect(result).toBe(data);
    });

    it('should keep the quotes of a large JSON string value', () => {
      const body = JSON.stringify('Lorem ipsum dolor sit amet, "consectetur" adipiscing elit, sed do eiusmod tempor incididunt ut labore');
      const result = formatResponse(JSON.parse(body), createLargeBase64Buffer(body), 'application/json', undefined, 100);

      expect(result).toBe(body);
    });

    it('should keep the quotes of a large JSON string value decoded from Latin-1', () => {
      const data = `${'a'.repeat(101)}éé`;
      const latin1Buffer = Buffer.from(JSON.stringify(data), 'latin1').toString('base64');
      const result = formatResponse(data, latin1Buffer, 'application/json', undefined, 100);

      expect(result).toBe(JSON.stringify(data));
    });
  });

  describe('XML mode', () => {
    it('should format normal sized XML responses', () => {
      const xmlData = '<root><item>value</item></root>';
      const dataBuffer = createBase64Buffer(xmlData);
      const result = formatResponse(xmlData, dataBuffer, 'application/xml');

      expect(typeof result).toBe('string');
      expect(result).toContain('root');
      expect(result).toContain('item');
    });

    it('should handle large XML responses', () => {
      const xmlData = '<root><item>value</item><description>Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore</description><content>Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo</content></root>';
      const largeBuffer = createLargeBase64Buffer(xmlData);
      const result = formatResponse(xmlData, largeBuffer, 'application/xml', undefined, 100);

      expect(typeof result).toBe('string');
      expect(result).toContain('Lorem ipsum');
    });
  });

  describe('other modes', () => {
    it('should handle string data for non-JSON/XML modes', () => {
      const data = 'plain text content';
      const dataBuffer = createBase64Buffer(data);
      const result = formatResponse(data, dataBuffer, 'text/plain');

      expect(result).toBe('plain text content');
      expect(typeof result).toBe('string');
    });

    it('should handle large object data for other modes', () => {
      const data = {
        message: 'hello',
        description: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua',
        content: 'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat'
      };
      const largeBuffer = createLargeBase64Buffer(data);
      const result = formatResponse(data, largeBuffer, 'text/plain', undefined, 100);

      expect(typeof result).toBe('string');
      expect(result).toContain('Lorem ipsum');
    });
  });

  describe('data type handling', () => {
    it('should handle different data types and always return string', () => {
      const testCases = [
        [123, createBase64Buffer('123'), 'application/json'],
        [true, createBase64Buffer('true'), 'application/json'],
        [null, createBase64Buffer('null'), 'application/json'],
        [[], createBase64Buffer('[]'), 'application/json']
      ];

      testCases.forEach(([data, buffer, mode]) => {
        const result = formatResponse(data, buffer, mode);
        expect(typeof result).toBe('string');
      });
    });
  });

  describe('charset handling', () => {
    // "Γειά σου" encoded as windows-1253
    const greekWin1253 = Buffer.from([0xC3, 0xE5, 0xE9, 0xDC, 0x20, 0xF3, 0xEF, 0xF5]);
    const greekBase64 = greekWin1253.toString('base64');
    const expected = 'Γειά σου';

    it('decodes raw output using the given charset', () => {
      const charset = 'windows-1253';
      expect(formatResponse(expected, greekBase64, 'raw', null, undefined, charset)).toBe(expected);
    });

    it('decodes html output using the given charset', () => {
      const html = Buffer.concat([Buffer.from('<p>'), greekWin1253, Buffer.from('</p>')]).toString('base64');
      const charset = 'windows-1253';
      expect(formatResponse(expected, html, 'html', null, undefined, charset)).toContain(expected);
    });

    it('decodes json output using the given charset', () => {
      const json = Buffer.concat([Buffer.from('{"msg":"'), greekWin1253, Buffer.from('"}')]).toString('base64');
      const charset = 'windows-1253';
      expect(formatResponse({ msg: expected }, json, 'json', null, undefined, charset)).toContain(expected);
    });

    it('falls back to utf-8 for missing or unknown charsets', () => {
      const utf8 = Buffer.from('héllo').toString('base64');
      expect(formatResponse('héllo', utf8, 'raw', null, undefined, 'bogus-1')).toBe('héllo');
      expect(formatResponse('héllo', utf8, 'raw')).toBe('héllo');
    });
  });
});
