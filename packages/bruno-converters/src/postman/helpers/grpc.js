import { GRPC_METHOD_TYPES } from '@usebruno/common';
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

const readGrpcMethodType = (FileDescriptorSet, methodDescriptor, methodPath) => {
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

    if (method.clientStreaming && method.serverStreaming) return GRPC_METHOD_TYPES.BIDI_STREAMING;
    if (method.clientStreaming) return GRPC_METHOD_TYPES.CLIENT_STREAMING;
    if (method.serverStreaming) return GRPC_METHOD_TYPES.SERVER_STREAMING;
    return GRPC_METHOD_TYPES.UNARY;
  } catch {
    return '';
  }
};

export const createGrpcMethodTypeReader = async () => {
  try {
    const { default: { FileDescriptorSet } } = await import('protobufjs/ext/descriptor/index.js');
    return (methodDescriptor, methodPath) => readGrpcMethodType(FileDescriptorSet, methodDescriptor, methodPath);
  } catch {
    return () => '';
  }
};
