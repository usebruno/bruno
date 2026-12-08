import { bruToJsonV2, jsonToBruV2 } from '@usebruno/lang';
import type { SocketIoDraftItem, SocketIoEvent, SocketIoJsonValue } from '@usebruno/schema-types/requests/socketio';
import { parseYml, stringifyYml } from '../yml/utils';

const record = (value: unknown): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected Socket.IO object');
  return value as Record<string, unknown>;
};

const keys = (value: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new Error('Unsupported Socket.IO field');
};

const singleLine = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`Invalid Socket.IO ${field}`);
  }
  return value;
};

const positiveInteger = (value: unknown, field: string, max = 2147483647): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`Invalid Socket.IO ${field}`);
  }
  return value;
};

const jsonValue = (value: unknown, depth = 0): SocketIoJsonValue => {
  if (depth > 64) throw new Error('Socket.IO event argument nesting exceeds limit');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((entry) => jsonValue(entry, depth + 1));
  if (typeof value === 'object' && value !== null) {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Error('Socket.IO arguments must be JSON values');
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, jsonValue(entry, depth + 1)]));
  }
  throw new Error('Socket.IO arguments must be JSON values');
};

const reserved = new Set(['connect', 'connect_error', 'disconnect', 'disconnecting', 'newListener', 'removeListener']);

const eventValue = (input: unknown): SocketIoEvent => {
  const value = record(input);
  keys(value, ['event', 'args', 'acknowledgement', 'timeout']);
  const event = singleLine(value.event, 'event');
  if (reserved.has(event)) throw new Error('Reserved Socket.IO event name');
  if (!Array.isArray(value.args)) throw new Error('Socket.IO event arguments must be an array');
  if (value.acknowledgement !== undefined && typeof value.acknowledgement !== 'boolean') throw new Error('Invalid Socket.IO acknowledgement flag');
  return {
    event,
    args: value.args.map((entry) => jsonValue(entry)),
    acknowledgement: value.acknowledgement === true,
    timeout: positiveInteger(value.timeout ?? 5000, 'acknowledgement timeout')
  };
};

export const normalizeSocketIoDraft = (input: unknown): SocketIoDraftItem => {
  const item = record(input);
  keys(item, ['type', 'name', 'seq', 'request']);
  if (item.type !== 'socketio-request') throw new Error('Not a Socket.IO draft request');
  const request = record(item.request);
  keys(request, ['url', 'path', 'transport', 'events']);
  const url = singleLine(request.url, 'url');
  // Concrete URLs must be valid HTTP(S); variable expressions are deferred to runtime.
  if (!url.includes('{{')) {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) throw new Error('Invalid Socket.IO URL');
  }
  const path = singleLine(request.path ?? '/socket.io', 'path');
  if (!path.startsWith('/') || /[?#]/.test(path)) throw new Error('Invalid Socket.IO path');
  const transport = request.transport ?? 'websocket';
  if (transport !== 'websocket' && transport !== 'polling') throw new Error('Invalid Socket.IO transport');
  const events = request.events ?? [];
  if (!Array.isArray(events)) throw new Error('Socket.IO events must be an array');
  return {
    type: 'socketio-request',
    name: singleLine(item.name, 'name'),
    seq: positiveInteger(item.seq ?? 1, 'sequence'),
    request: { url, path, transport, events: events.map(eventValue) }
  };
};

export const parseSocketIoBru = (content: string): SocketIoDraftItem => {
  const parsed = record(bruToJsonV2(content));
  keys(parsed, ['meta', 'socketio']);
  const meta = record(parsed.meta);
  keys(meta, ['type', 'name', 'seq']);
  if (meta.type !== 'socketio') throw new Error('Not a Socket.IO .bru draft');
  const socketio = record(parsed.socketio);
  const events = socketio.events === undefined ? [] : JSON.parse(String(socketio.events));
  return normalizeSocketIoDraft({ type: 'socketio-request', name: meta.name, seq: Number(meta.seq ?? 1), request: { ...socketio, events } });
};

export const stringifySocketIoBru = (input: SocketIoDraftItem): string => {
  const { name, seq, request } = normalizeSocketIoDraft(input);
  return jsonToBruV2({
    meta: { type: 'socketio', name, seq },
    socketio: { url: request.url, path: request.path, transport: request.transport, events: JSON.stringify(request.events) }
  });
};

export const parseSocketIoYml = (content: string): SocketIoDraftItem => {
  const parsed = record(parseYml(content));
  keys(parsed, ['info', 'socketio']);
  const info = record(parsed.info);
  keys(info, ['type', 'name', 'seq']);
  if (info.type !== 'socketio') throw new Error('Not a Socket.IO YAML draft');
  return normalizeSocketIoDraft({ type: 'socketio-request', name: info.name, seq: info.seq, request: parsed.socketio });
};

export const stringifySocketIoYml = (input: SocketIoDraftItem): string => {
  const { name, seq, request } = normalizeSocketIoDraft(input);
  return stringifyYml({ info: { type: 'socketio', name, seq }, socketio: request });
};
