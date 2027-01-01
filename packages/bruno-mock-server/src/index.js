const mockServer = require('./server');
const mockServerStore = require('./store');
const mockRuleMatcher = require('./server/rule-matcher');
const mockResponseRoutes = require('./server/route-map');
const mockSpecRoutes = require('./spec-import');
const mockExampleGenerator = require('./spec-import/example-generator');

module.exports = {
  mockServer,
  ...mockServerStore,
  ...mockRuleMatcher,
  ...mockResponseRoutes,
  ...mockSpecRoutes,
  ...mockExampleGenerator
};
