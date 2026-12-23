const { interpolateString } = require('../../src/runner/interpolate-string');

test('OAuth2 variables override request variables but not runtime variables', () => {
  const options = {
    requestVariables: { name: 'request-name', value: 'request-value' },
    oauth2CredentialVariables: { name: 'credential-name', value: 'credential-value' },
    runtimeVariables: { value: 'runtime-value' }
  };
  expect(interpolateString('{{name}}', options)).toBe('credential-name');
  expect(interpolateString('{{value}}', options)).toBe('runtime-value');
  expect(interpolateString('{{$oauth2.example.access_token}}', {
    oauth2CredentialVariables: { '$oauth2.example.access_token': 'synthetic' }
  })).toBe('synthetic');
});
