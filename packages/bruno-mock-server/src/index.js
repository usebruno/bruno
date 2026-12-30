const mockServer = require('./mock-server');
const mockServerStore = require('./mock-server-store');
const mockRuleMatcher = require('./mock-rule-matcher');
const mockResponseRoutes = require('./mock-response-routes');
const mockSpecRoutes = require('./mock-spec-routes');
const mockExampleGenerator = require('./mock-example-generator');
const { identifyMockOnPort } = require('./port-probe');
const { ALL_INTERFACES_HOSTS, AUTOMATIC_PORT, DEFAULT_MOCK_SERVER_PORT, LOCALHOST_IPV4, MAX_DELAY_MS } = require('./constants');
const { REDACTED_VALUE, isSensitiveName } = require('./utils');

module.exports = {
  mockServer,
  ...mockServerStore,
  ...mockRuleMatcher,
  ...mockResponseRoutes,
  ...mockSpecRoutes,
  ...mockExampleGenerator,
  identifyMockOnPort,
  ALL_INTERFACES_HOSTS,
  AUTOMATIC_PORT,
  DEFAULT_MOCK_SERVER_PORT,
  LOCALHOST_IPV4,
  MAX_DELAY_MS,
  REDACTED_VALUE,
  isSensitiveName
};
