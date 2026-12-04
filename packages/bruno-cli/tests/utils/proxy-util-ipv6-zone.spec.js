const { setupProxyAgents } = require('../../src/utils/proxy-util');

describe('CLI proxy-util IPv6 link-local zone identifier support', () => {
  test('preserves bracketed IPv6 zone URL through setupProxyAgents for downstream Axios zone handling', async () => {
    const requestConfig = {
      url: 'http://[fe80::1%25eth1]:8080/api/status',
      headers: {}
    };

    await setupProxyAgents({
      requestConfig,
      proxyMode: 'off',
      httpsAgentRequestFields: { keepAlive: true }
    });

    expect(requestConfig.url).toBe('http://[fe80::1%25eth1]:8080/api/status');
  });
});
