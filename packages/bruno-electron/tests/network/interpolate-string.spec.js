const { interpolateString } = require('../../src/ipc/network/interpolate-string');

test('interpolates OAuth2 credential variables and gives runtime variables precedence', () => {
  const placeholder = '{{$oauth2.example.token}}';
  const oauth2CredentialVariables = { '$oauth2.example.token': 'stored-token' };

  expect(interpolateString(placeholder, { oauth2CredentialVariables })).toBe('stored-token');
  expect(interpolateString(placeholder, {
    oauth2CredentialVariables,
    runtimeVariables: { '$oauth2.example.token': 'runtime-token' }
  })).toBe('runtime-token');
});
