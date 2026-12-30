const DEFAULT_MOCK_SERVER_PORT = 4000;
const AUTOMATIC_PORT = 'auto';
const LOCALHOST_IPV4 = '127.0.0.1';
const ALL_INTERFACES_HOSTS = ['0.0.0.0', '::'];
const MAX_LOGGED_BODY_BYTES = 64 * 1024;
// setTimeout fires at once for anything larger.
const MAX_DELAY_MS = 2147483647;
// Every mock names itself in its `Server` header, so a port holder can be identified over HTTP.
const MOCK_SERVER_HEADER_PREFIX = 'BrunoMock/';

module.exports = {
  ALL_INTERFACES_HOSTS,
  AUTOMATIC_PORT,
  DEFAULT_MOCK_SERVER_PORT,
  LOCALHOST_IPV4,
  MAX_DELAY_MS,
  MAX_LOGGED_BODY_BYTES,
  MOCK_SERVER_HEADER_PREFIX
};
