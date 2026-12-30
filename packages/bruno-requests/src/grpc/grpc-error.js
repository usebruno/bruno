import { status } from '@grpc/grpc-js';
import { processGrpcMetadata } from './grpc-metadata';

// grpc-js writes the status into the message ("14 UNAVAILABLE: ..."), and wrappers such as the
// reflection client's exception keep nothing but that message — so it is the only place left to
// read a code from once the status object is gone.
const STATUS_IN_MESSAGE = /\b(\d{1,2}) ([A-Z][A-Z_]+)\b/;

const inferStatusCode = (message) => {
  const match = STATUS_IN_MESSAGE.exec(message);
  if (!match) return status.UNKNOWN;

  const code = Number(match[1]);
  return status[code] === match[2] ? code : status.UNKNOWN;
};

const getErrorText = (error) => {
  if (typeof error === 'string') return error;
  if (typeof error?.message === 'string' && error.message.trim()) return error.message;
  if (typeof error?.details === 'string' && error.details.trim()) return error.details;

  const text = String(error);
  return text === '[object Object]' ? '' : text;
};

/**
 * Flattens a gRPC error into the plain object the renderer reads.
 *
 * An Error only survives the trip to the renderer as data: the structured clone behind an IPC
 * payload carries own enumerable properties, and an Error keeps `message` and `stack` as
 * non-enumerable ones — so an Error instance arrives as `{}` and every detail of the failure is
 * lost. Everything the response pane needs has to be spelled out here, before it is sent.
 *
 * @param {Error|Object|string|null} error - Anything a gRPC call failed with
 * @returns {{ code: number, details: string, message: string, metadata?: Array }|null}
 */
export const serializeGrpcError = (error) => {
  if (error === null || error === undefined) return null;

  const message = getErrorText(error);
  const details = typeof error?.details === 'string' && error.details.trim() ? error.details : message;
  const code = typeof error?.code === 'number' ? error.code : inferStatusCode(message);
  const metadata = error?.metadata
    ? processGrpcMetadata(error.metadata.getMap ? error.metadata.getMap() : error.metadata)
    : null;

  return { code, details, message, ...(metadata ? { metadata } : {}) };
};
