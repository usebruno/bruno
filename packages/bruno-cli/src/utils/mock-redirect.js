const { mockServer } = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../constants');
const { createMockCommandError, formatMockUrl, resolveMock } = require('./mock');

const MOCK_HOST = '127.0.0.1';
const DEFAULT_PORT = 4000;

const parseMockMapping = (value) => {
  const separatorIndex = value.indexOf('=');
  const origin = separatorIndex > 0 ? value.slice(0, separatorIndex).trim() : '';
  const mockReference = separatorIndex > 0 ? value.slice(separatorIndex + 1).trim() : '';

  let parsedOrigin = null;
  try {
    parsedOrigin = origin ? new URL(origin) : null;
  } catch {
    parsedOrigin = null;
  }

  if (!parsedOrigin || !['http:', 'https:'].includes(parsedOrigin.protocol) || !mockReference) {
    throw createMockCommandError(
      `Invalid --mock "${value}". Use "<origin>=<mock>", for example "https://api.example.com=orders-api".`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }

  return { origin: parsedOrigin.origin, mockReference };
};

const startMockRedirects = async (mockOptions, workspacePathOption) => {
  const values = (Array.isArray(mockOptions) ? mockOptions : [mockOptions]).filter(Boolean);
  const redirects = [];

  for (const value of values) {
    const { origin, mockReference } = parseMockMapping(String(value));
    const mock = resolveMock(mockReference, workspacePathOption);
    const port = await mockServer.suggestPort(mock.configuredPort || DEFAULT_PORT);

    await mockServer.start({
      mockServerUid: mock.instance.uid,
      serverName: mock.instance.name,
      sourceType: mock.instance.sourceType,
      collectionPath: mock.instance.collectionPathname,
      specPath: mock.instance.specPath,
      workspacePath: mock.workspacePath,
      port,
      host: MOCK_HOST,
      globalDelay: mock.instance.globalDelay
    });

    redirects.push({ origin, mockUid: mock.instance.uid, mockName: mock.instance.name, mockUrl: formatMockUrl(MOCK_HOST, port) });
  }

  return redirects;
};

const stopMockRedirects = async (redirects) => {
  await Promise.all(redirects.map((redirect) => mockServer.stop(redirect.mockUid)));
};

const redirectToMock = (url, redirects) => {
  if (!redirects?.length) {
    return url;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return url;
  }

  const redirect = redirects.find((entry) => entry.origin === parsedUrl.origin);
  return redirect ? `${redirect.mockUrl}${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}` : url;
};

module.exports = { redirectToMock, startMockRedirects, stopMockRedirects };
