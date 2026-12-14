const { describe, it, expect, beforeAll } = require('@jest/globals');
const Bru = require('../src/bru');
const ScriptRuntime = require('../src/runtime/script-runtime');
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
