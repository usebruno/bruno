const { afterAll, beforeAll, describe, test } = require('@jest/globals');
const { certificateErrors } = require('../../../../e2e/tests/ssl/basic-ssl/fixture');
const {
  assertAccepted,
  assertRejected,
  startCliTlsFixture
} = require('./helpers/tls');

jest.setTimeout(60000);

describe('Bruno CLI certificate verification', () => {
  let fixture;

  beforeAll(async () => {
    fixture = await startCliTlsFixture();
  });

  afterAll(async () => {
    await fixture?.close();
  });

  test('accepts a certificate signed by a trusted CA', async () => {
    assertAccepted(await fixture.request('trusted'));
  });

  test('accepts a trusted certificate with --insecure', async () => {
    assertAccepted(await fixture.request('trusted', ['--insecure']));
  });

  test('rejects a self-signed certificate by default', async () => {
    assertRejected(await fixture.request('selfSigned'), certificateErrors.selfSigned);
  });

  test('accepts a self-signed certificate with --insecure', async () => {
    assertAccepted(await fixture.request('selfSigned', ['--insecure']));
  });

  test('rejects an expired certificate from a trusted CA', async () => {
    assertRejected(await fixture.request('expired'), certificateErrors.expired);
  });

  test('rejects a certificate with the wrong hostname', async () => {
    assertRejected(await fixture.request('wrongHost'), certificateErrors.wrongHost);
  });

  test('rejects a certificate signed by an unknown CA', async () => {
    assertRejected(await fixture.request('unknownRoot'), certificateErrors.unknownRoot);
  });

  test('accepts the same certificate after explicitly trusting its CA', async () => {
    assertAccepted(await fixture.request('unknownRoot', [
      '--cacert', fixture.unknownCaPath,
      '--ignore-truststore'
    ]));
  });

  test('rejects a certificate with a missing intermediate', async () => {
    assertRejected(await fixture.request('incompleteChain'), certificateErrors.incompleteChain);
  });

  test('accepts the same certificate when the intermediate is sent', async () => {
    assertAccepted(await fixture.request('completeChain'));
  });
});
