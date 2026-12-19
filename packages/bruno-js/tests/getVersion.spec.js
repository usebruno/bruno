const { describe, it, expect, beforeAll } = require('@jest/globals');
const Bru = require('../src/bru');
const ScriptRuntime = require('../src/runtime/script-runtime');
const TestRuntime = require('../src/runtime/test-runtime');
const VarsRuntime = require('../src/runtime/vars-runtime');
const AssertRuntime = require('../src/runtime/assert-runtime');
const GrpcScriptRuntime = require('../src/grpc/grpc-script-runtime');
const { loader: quickJsLoader } = require('../src/sandbox/quickjs');

const makeBru = (runtime) =>
  new Bru({
    runtime,
    envVariables: {},
    runtimeVariables: {},
    processEnvVars: {},
    collectionPath: '/',
    collectionName: 'Test',
    appVersion: '1.2.3'
  });

describe.each(['quickjs', 'nodevm'])('bru.getVersion on %s', (runtime) => {
  it('returns the app version the host passed', () => {
    expect(makeBru(runtime).getVersion()).toBe('1.2.3');
  });
});

describe('bru.getVersion', () => {
  it('returns undefined when the host did not pass a version', () => {
    const bru = new Bru({ runtime: 'nodevm' });
    expect(bru.getVersion()).toBeUndefined();
  });
});

describe('bru.getVersion in a quickjs pre-request script', () => {
  beforeAll(async () => {
    await quickJsLoader();
  });

  it('lets the script read the app version', async () => {
    const request = { method: 'GET', url: 'http://localhost', headers: {} };
    const script = `bru.setVar('v', bru.getVersion());`;

    const result = await new ScriptRuntime({ runtime: 'quickjs', appVersion: '1.2.3' }).runRequestScript(
      script,
      request,
      {},
      {},
      '.',
      () => {},
      {}
    );

    expect(result.runtimeVariables.v).toBe('1.2.3');
  });
});

describe.each(['quickjs', 'nodevm'])('bru.getVersion in runtimes (%s)', (runtime) => {
  beforeAll(async () => {
    await quickJsLoader();
  });

  const request = { method: 'GET', url: 'http://localhost', headers: {} };
  const response = { status: 200, statusText: 'OK', headers: {}, data: {} };

  it('TestRuntime returns the version to the tests file', async () => {
    const result = await new TestRuntime({ runtime, appVersion: '1.2.3' }).runTests(
      `bru.setVar('v', bru.getVersion());`,
      request,
      response,
      {},
      {},
      '.',
      () => {},
      process.env
    );

    expect(result.runtimeVariables.v).toBe('1.2.3');
  });

  it('VarsRuntime returns the version to post-response vars', () => {
    const result = new VarsRuntime({ runtime, appVersion: '1.2.3' }).runPostResponseVars(
      [{ name: 'v', value: 'bru.getVersion()', enabled: true }],
      request,
      response,
      {},
      {},
      '.',
      process.env
    );

    expect(result.runtimeVariables.v).toBe('1.2.3');
  });

  it('AssertRuntime returns the version to assertions', () => {
    const results = new AssertRuntime({ runtime, appVersion: '1.2.3' }).runAssertions(
      [{ name: 'bru.getVersion()', value: 'eq 1.2.3', enabled: true }],
      request,
      response,
      {},
      {},
      process.env
    );

    expect(results[0].status).toBe('pass');
  });

  it('GrpcScriptRuntime returns the version to grpc scripts', async () => {
    const result = await new GrpcScriptRuntime({ runtime, appVersion: '1.2.3' }).runGrpcRequestScript({
      script: `bru.setVar('v', bru.getVersion());`,
      request: { url: 'grpcb.in:9000', method: '/hello.HelloService/SayHello', methodType: 'unary' },
      envVariables: {},
      runtimeVariables: {},
      collectionPath: '.',
      onConsoleLog: () => {},
      processEnvVars: process.env
    });

    expect(result.runtimeVariables.v).toBe('1.2.3');
  });
});
