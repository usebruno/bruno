import { FileDescriptorSet } from 'protobufjs/ext/descriptor';
import { ensureString } from './values';

const splitMethodPath = (methodPath) => {
  const path = ensureString(methodPath).trim().replace(/^\//, '');
  const separatorIndex = path.includes('/') ? path.lastIndexOf('/') : path.lastIndexOf('.');
  if (separatorIndex <= 0) return { service: '', method: path };

  return { service: path.slice(0, separatorIndex), method: path.slice(separatorIndex + 1) };
};

export const toBrunoGrpcMethod = (methodPath) => {
  const { service, method } = splitMethodPath(methodPath);
  return service ? `/${service}/${method}` : method;
};

export const readGrpcMethodType = (methodDescriptor, methodPath) => {
  if (typeof methodDescriptor !== 'string' || !methodDescriptor) return '';

  try {
    const { method: methodName } = splitMethodPath(methodPath);
    if (!methodName) return '';

    const { file } = FileDescriptorSet.decode(Uint8Array.from(atob(methodDescriptor), (char) => char.charCodeAt(0)));
    const method = file
      .flatMap((fileDescriptor) => fileDescriptor.service)
      .flatMap((service) => service.method)
      .find((candidate) => candidate.name === methodName);

    if (!method) return '';

    if (method.clientStreaming && method.serverStreaming) return 'bidi-streaming';
    if (method.clientStreaming) return 'client-streaming';
    if (method.serverStreaming) return 'server-streaming';
    return 'unary';
  } catch {
    return '';
  }
};
