import { sortResponseHeaders } from './index';

describe('sortResponseHeaders', () => {
  const headers = {
    'X-Request-Id': 'request-id',
    'content-type': 'application/json',
    'Accept': '*/*'
  };

  it('keeps the arrival order by default', () => {
    expect(sortResponseHeaders(headers)).toEqual(Object.entries(headers));
    expect(sortResponseHeaders(headers, 'default')).toEqual(Object.entries(headers));
  });

  it('sorts header names A-Z regardless of capitalization', () => {
    expect(sortResponseHeaders(headers, 'asc')).toEqual([
      ['Accept', '*/*'],
      ['content-type', 'application/json'],
      ['X-Request-Id', 'request-id']
    ]);
  });

  it('sorts header names Z-A regardless of capitalization', () => {
    expect(sortResponseHeaders(headers, 'desc')).toEqual([
      ['X-Request-Id', 'request-id'],
      ['content-type', 'application/json'],
      ['Accept', '*/*']
    ]);
  });
});
