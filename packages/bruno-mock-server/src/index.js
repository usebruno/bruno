const mockServer = require('./mock-server');
const mockServerStore = require('./mock-server-store');
const mockRuleMatcher = require('./mock-rule-matcher');
const mockResponseRoutes = require('./mock-response-routes');
const mockSpecRoutes = require('./mock-spec-routes');
const mockExampleGenerator = require('./mock-example-generator');
const {
  RUN_IDENTITY,
  confirmRunIdentity,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath
} = require('./mock-run-state');
const { ALL_INTERFACES_HOSTS, AUTOMATIC_PORT, DEFAULT_MOCK_SERVER_PORT, LOCALHOST_IPV4 } = require('./constants');
const { REDACTED_VALUE, isSensitiveName } = require('./utils');

module.exports = {
  mockServer,
  ...mockServerStore,
  ...mockRuleMatcher,
  ...mockResponseRoutes,
  ...mockSpecRoutes,
  ...mockExampleGenerator,
  RUN_IDENTITY,
  confirmRunIdentity,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath,
  ALL_INTERFACES_HOSTS,
  AUTOMATIC_PORT,
  DEFAULT_MOCK_SERVER_PORT,
  LOCALHOST_IPV4,
  REDACTED_VALUE,
  isSensitiveName
};
