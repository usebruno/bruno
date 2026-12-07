import { buildTimelineEntries } from './buildEntries';

const request = (requestUid, timestamp) => ({ type: 'request', itemUid: 'item-1', requestUid, timestamp });
const oauth = (requestUid, timestamp) => ({
  type: 'oauth2',
  itemUid: 'item-1',
  requestUid,
  timestamp,
  data: { debugInfo: [{ url: 'token' }] }
});

describe('buildTimelineEntries', () => {
  it('pairs each OAuth call with the request it authorized, though it is stamped after it', () => {
    const storedNewestFirst = [request('req-2', 400), request('req-1', 200)];
    const entries = buildTimelineEntries([oauth('req-1', 205), oauth('req-2', 405), ...storedNewestFirst], 'item-1', null);

    expect(entries.map(({ type, timestamp }) => [type, timestamp])).toEqual([
      ['request', 400],
      ['oauth2', 399],
      ['request', 200],
      ['oauth2', 199]
    ]);
  });
});
