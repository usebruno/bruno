import { resolveGrpcEndpoint } from './index';

const item = {
  uid: 'item-1',
  type: 'grpc-request',
  request: { url: '{{host}}', params: [], headers: [], vars: { req: [], res: [] } }
};

const collectionWithHost = (hostValue) => ({
  uid: 'coll-1',
  activeEnvironmentUid: 'env-1',
  environments: [{ uid: 'env-1', name: 'env-1', variables: [{ name: 'host', value: hostValue, enabled: true }] }],
  items: [item],
  globalEnvironmentVariables: {},
  processEnvVariables: {},
  runtimeVariables: {},
  promptVariables: {},
  workspaceProcessEnvVariables: {},
  globalEnvSecrets: []
});

describe('resolveGrpcEndpoint', () => {
  it('resolves the variables the endpoint is made of', () => {
    expect(resolveGrpcEndpoint('{{host}}', collectionWithHost('grpc://localhost:50051'), item)).toBe(
      'grpc://localhost:50051'
    );
  });

  it('trims the surrounding whitespace off the resolved endpoint', () => {
    expect(resolveGrpcEndpoint('  {{host}}  ', collectionWithHost('grpc://localhost:50051'), item)).toBe(
      'grpc://localhost:50051'
    );
  });

  it('reports no endpoint for a blank or whitespace-only url', () => {
    expect(resolveGrpcEndpoint('', collectionWithHost('grpc://localhost:50051'), item)).toBeNull();
    expect(resolveGrpcEndpoint('   ', collectionWithHost('grpc://localhost:50051'), item)).toBeNull();
  });

  it('reports no endpoint when the variable the url is made of resolves to nothing', () => {
    expect(resolveGrpcEndpoint('{{host}}', collectionWithHost(''), item)).toBeNull();
    expect(resolveGrpcEndpoint('{{host}}', collectionWithHost('   '), item)).toBeNull();
  });

  it('reports no endpoint for a non-string url', () => {
    expect(resolveGrpcEndpoint(undefined, collectionWithHost('grpc://localhost:50051'), item)).toBeNull();
    expect(resolveGrpcEndpoint({}, collectionWithHost('grpc://localhost:50051'), item)).toBeNull();
  });

  it('keeps the un-interpolated string when the variable is missing from scope', () => {
    expect(resolveGrpcEndpoint('{{missing}}', collectionWithHost('grpc://localhost:50051'), item)).toBe('{{missing}}');
  });
});
