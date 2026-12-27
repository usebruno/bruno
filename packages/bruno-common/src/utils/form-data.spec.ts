import { describe, it, expect } from '@jest/globals';
import { buildFormUrlEncodedPayload, isFormData, getMediaType, extractBoundaryFromContentType } from './form-data';
import FormData from 'form-data';

describe('buildFormUrlEncodedPayload', () => {
  it('should handle single key-value pair', () => {
    const requestObj = [{ name: 'item', value: 2 }];
    const expected = 'item=2';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle multiple key-value pairs with unique keys', () => {
    const requestObj = [
      { name: 'item1', value: 2 },
      { name: 'item2', value: 3 }
    ];
    const expected = 'item1=2&item2=3';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle multiple key-value pairs with the same key', () => {
    const requestObj = [
      { name: 'item', value: 2 },
      { name: 'item', value: 3 }
    ];
    const expected = 'item=2&item=3';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle mixed key-value pairs with unique and duplicate keys', () => {
    const requestObj = [
      { name: 'item1', value: 2 },
      { name: 'item2', value: 3 },
      { name: 'item1', value: 4 }
    ];
    const expected = 'item1=2&item2=3&item1=4';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle empty array', () => {
    const result = buildFormUrlEncodedPayload([]);
    expect(result).toEqual('');
  });

  it('should handle array with undefined and null values', () => {
    const requestObj = [
      { name: 'item1', value: undefined },
      { name: 'item2', value: null as any },
      { name: 'item3', value: '' },
      { name: 'item4', value: 0 }
    ];
    const expected = 'item1=&item2=&item3=&item4=0';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle array with special characters in names and values', () => {
    const requestObj = [
      { name: 'item with spaces', value: 'value with spaces' },
      { name: 'item&special', value: 'value&special' },
      { name: 'item=equals', value: 'value=equals' },
      { name: 'item%percent', value: 'value%percent' }
    ];
    const expected = 'item+with+spaces=value+with+spaces&item%26special=value%26special&item%3Dequals=value%3Dequals&item%25percent=value%25percent';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should handle array with numeric and boolean values', () => {
    const requestObj = [
      { name: 'number', value: 42 },
      { name: 'float', value: 3.14 },
      { name: 'boolean_true', value: true },
      { name: 'boolean_false', value: false }
    ];
    const expected = 'number=42&float=3.14&boolean_true=true&boolean_false=false';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should preserve parameter order in array format', () => {
    const requestObj = [
      { name: 'z', value: '1' },
      { name: 'a', value: '2' },
      { name: 'm', value: '3' }
    ];
    const expected = 'z=1&a=2&m=3';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });

  it('should ignore invalid items inside params array', () => {
    const requestObj: any[] = [
      { name: 'item1', value: 'a' },
      'not-an-object',
      { value: 'missingName' },
      42,
      { name: 'item2', value: 'b' },
      { name: 'item3' }, // missing value should default to empty string
      null,
      undefined,
      { name: '', value: 'empty_name' }, // empty name should still work
      { name: 'valid', value: 'c' }
    ];
    const expected = 'item1=a&item2=b&item3=&=empty_name&valid=c';
    const result = buildFormUrlEncodedPayload(requestObj);
    expect(result).toEqual(expected);
  });
});

describe('isFormData', () => {
  it('should return true for objects with FormData constructor name', () => {
    const mockFormData = {
      constructor: { name: 'FormData' }
    };
    expect(isFormData(mockFormData)).toBe(true);
  });

  it('should return false for null', () => {
    expect(isFormData(null)).toBe(false);
  });

  it('should return false for undefined', () => {
    expect(isFormData(undefined)).toBe(false);
  });

  it('should return false for plain objects', () => {
    expect(isFormData({})).toBe(false);
    expect(isFormData({ key: 'value' })).toBe(false);
  });

  it('should return false for arrays', () => {
    expect(isFormData([])).toBe(false);
    expect(isFormData([1, 2, 3])).toBe(false);
  });

  it('should return false for primitives', () => {
    expect(isFormData('string')).toBe(false);
    expect(isFormData(123)).toBe(false);
    expect(isFormData(true)).toBe(false);
  });

  it('should return false for objects with different constructor names', () => {
    class CustomClass {}
    const customObj = new CustomClass();
    expect(isFormData(customObj)).toBe(false);
  });

  it('should return false for objects without constructor', () => {
    const obj = Object.create(null);
    expect(isFormData(obj)).toBe(false);
  });

  it('should return true for actual FormData instance from form-data library', () => {
    const formData = new FormData();
    formData.append('key', 'value');
    expect(isFormData(formData)).toBe(true);
  });
});

describe('getMediaType', () => {
  it('should drop parameters from the Content-Type', () => {
    expect(getMediaType('application/json; charset=utf-8')).toBe('application/json');
    expect(getMediaType('multipart/mixed; boundary=my-boundary; charset=utf-8')).toBe('multipart/mixed');
  });

  it('should lowercase the media type', () => {
    expect(getMediaType('Application/JSON')).toBe('application/json');
  });

  it('should trim whitespace around the media type', () => {
    expect(getMediaType('  application/x-www-form-urlencoded ; charset=utf-8')).toBe('application/x-www-form-urlencoded');
  });

  it('should return an empty string for non-string input', () => {
    expect(getMediaType(null)).toBe('');
    expect(getMediaType(undefined)).toBe('');
    expect(getMediaType(false)).toBe('');
    expect(getMediaType(123)).toBe('');
    expect(getMediaType({})).toBe('');
  });

  it('should return an empty string for an empty Content-Type', () => {
    expect(getMediaType('')).toBe('');
  });
});

describe('extractBoundaryFromContentType', () => {
  it('should extract boundary from Content-Type header', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; boundary=my-boundary')).toBe('my-boundary');
  });

  it('should extract boundary with dashes', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; boundary=----WebKitFormBoundary7MA4YWxkTrZu0gW')).toBe('----WebKitFormBoundary7MA4YWxkTrZu0gW');
  });

  it('should extract boundary case-insensitively', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; BOUNDARY=my-boundary')).toBe('my-boundary');
    expect(extractBoundaryFromContentType('multipart/mixed; Boundary=my-boundary')).toBe('my-boundary');
  });

  it('should extract boundary when other params exist', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; charset=utf-8; boundary=my-boundary')).toBe('my-boundary');
    expect(extractBoundaryFromContentType('multipart/mixed; boundary=my-boundary; charset=utf-8')).toBe('my-boundary');
  });

  it('should return null when no boundary exists', () => {
    expect(extractBoundaryFromContentType('multipart/mixed')).toBeNull();
    expect(extractBoundaryFromContentType('application/json')).toBeNull();
  });

  it('should return null for non-string input', () => {
    expect(extractBoundaryFromContentType(null)).toBeNull();
    expect(extractBoundaryFromContentType(undefined)).toBeNull();
    expect(extractBoundaryFromContentType(123)).toBeNull();
    expect(extractBoundaryFromContentType({})).toBeNull();
  });

  it('should handle empty string', () => {
    expect(extractBoundaryFromContentType('')).toBeNull();
  });

  it('should extract boundary from quoted value', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; boundary="my-boundary"')).toBe('my-boundary');
  });

  it('should extract quoted boundary with spaces', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; boundary="my boundary value"')).toBe('my boundary value');
  });

  it('should extract quoted boundary when other params exist', () => {
    expect(extractBoundaryFromContentType('multipart/mixed; charset=utf-8; boundary="my-boundary"')).toBe('my-boundary');
  });

  it('should not match boundary= inside another parameter name', () => {
    expect(extractBoundaryFromContentType('multipart/form-data; x-boundary=fake; boundary=real')).toBe('real');
    expect(extractBoundaryFromContentType('multipart/form-data; myboundary="wrong"; boundary="right"')).toBe('right');
    expect(extractBoundaryFromContentType('multipart/form-data; x-boundary=fake')).toBeNull();
  });

  it('should extract boundary when preceded by semicolon without space', () => {
    expect(extractBoundaryFromContentType('multipart/form-data;boundary=my-boundary')).toBe('my-boundary');
  });

  it('should ignore semicolons inside quoted parameter values', () => {
    expect(
      extractBoundaryFromContentType('multipart/form-data; x-boundary=fake; note="text; boundary=fake; tail"; boundary=real')
    ).toBe('real');
    expect(
      extractBoundaryFromContentType('multipart/form-data; note="escaped \\"quote; boundary=fake\\""; boundary=real')
    ).toBe('real');
  });
});
