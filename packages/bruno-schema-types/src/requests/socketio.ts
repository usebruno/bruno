// Draft Socket.IO representation. Deliberately not part of the production Request union.
export type SocketIoJsonValue = null | boolean | number | string | SocketIoJsonValue[] | { [key: string]: SocketIoJsonValue };

export interface SocketIoEvent {
  event: string;
  args: SocketIoJsonValue[];
  acknowledgement: boolean;
  timeout: number;
}

export interface SocketIoRequest {
  url: string;
  path: string;
  transport: 'polling' | 'websocket';
  events: SocketIoEvent[];
}

export interface SocketIoDraftItem {
  type: 'socketio-request';
  name: string;
  seq: number;
  request: SocketIoRequest;
}
