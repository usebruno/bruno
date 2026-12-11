import { parseSocketIoBru, stringifySocketIoBru, parseSocketIoYml, stringifySocketIoYml } from './index';
import { parseBruRequest } from '../bru';
import parseYmlItem from '../yml/parseItem';
import type { SocketIoDraftItem } from '@usebruno/schema-types/requests/socketio';

const request: SocketIoDraftItem = {
  type: 'socketio-request',
  name: 'Chat',
  seq: 2,
  request: {
    url: '{{baseUrl}}/chat',
    path: '/engine.io',
    transport: 'polling',
    events: [
      { event: 'echo', args: [false, 0, null, '', 'line one\nline two', { nested: ['a', 4] }], acknowledgement: true, timeout: 2500 },
      { event: 'ping', args: [], acknowledgement: false, timeout: 5000 }
    ]
  }
};

describe('experimental Socket.IO request codecs', () => {
  it('round-trips a distinct .bru request with lossless JSON event arguments', () => {
    const bru = stringifySocketIoBru(request);
    expect(bru).toContain('type: socketio');
    expect(bru).toContain('socketio {');
    expect(parseSocketIoBru(bru)).toEqual(request);
    expect(stringifySocketIoBru(parseSocketIoBru(bru))).toBe(bru);
  });

  it('round-trips YAML and translates between the two draft formats', () => {
    const yml = stringifySocketIoYml(request);
    expect(yml).toContain('type: socketio');
    expect(parseSocketIoYml(yml)).toEqual(request);
    expect(parseSocketIoBru(stringifySocketIoBru(parseSocketIoYml(yml)))).toEqual(request);
  });

  it('preserves empty event arrays', () => {
    const empty = { ...request, request: { ...request.request, events: [] } };
    expect(parseSocketIoBru(stringifySocketIoBru(empty))).toEqual(empty);
    expect(parseSocketIoYml(stringifySocketIoYml(empty))).toEqual(empty);
  });

  it('rejects reserved events, non-array arguments and unknown fields', () => {
    expect(() => parseSocketIoYml('info: {type: socketio, name: Chat}\nsocketio: {url: "http://localhost", events: [{event: connect, args: []}]}')).toThrow(/Reserved/);
    expect(() => parseSocketIoYml('info: {type: socketio, name: Chat}\nsocketio: {url: "http://localhost", events: [{event: echo, args: nope}]}')).toThrow(/array/);
    expect(() => parseSocketIoYml('info: {type: socketio, name: Chat}\nsocketio: {url: "http://localhost", auth: secret}')).toThrow(/Unsupported/);
  });

  it('does not misinterpret a Socket.IO draft as an executable HTTP request', () => {
    expect(() => parseBruRequest(stringifySocketIoBru(request))).toThrow(/not enabled/);
    expect(() => parseBruRequest('meta {\n  name: Invalid\n  type: http\n}\n\nsocketio {\n  url: http://localhost\n}\n')).toThrow(/not enabled/);
    expect(() => parseYmlItem(stringifySocketIoYml(request))).toThrow(/Unsupported item type/);
    expect(parseBruRequest('meta {\n  name: Raw socket\n  type: ws\n}\n\nws {\n  url: ws://localhost:3000\n  body: ws\n  auth: none\n}\n').type).toBe('ws-request');
  });
});
