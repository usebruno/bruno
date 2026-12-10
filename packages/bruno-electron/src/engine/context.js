const { Cookie, CookieJar } = require('tough-cookie');
const { cloneDeep } = require('lodash');

/**
 * A cookie store backed by its own jar, so one execution context never sees
 * another's cookies. The main-process host can instead supply a store backed by
 * the app's persistent jar; the engine only depends on this interface.
 */
const createIsolatedCookieStore = ({ send = true, store = true } = {}) => {
  const jar = new CookieJar();

  return {
    shouldSend: () => send,
    shouldStore: () => store,
    add: (setCookieHeader, url) => {
      const cookie = Cookie.parse(setCookieHeader, { loose: true });
      if (!cookie) return;
      jar.setCookieSync(cookie, url, { ignoreError: true });
    },
    getCookieString: (url) => {
      const cookies = jar.getCookiesSync(url);
      return cookies
        .filter((cookie) => !cookie.expires || cookie.expires === 'Infinity' || cookie.expires > Date.now())
        .map((cookie) => cookie.cookieString())
        .join('; ');
    },
    snapshot: () => jar.toJSON()
  };
};

/**
 * Builds the mutable state one execution context owns, from an immutable
 * snapshot. Every virtual user in a load run gets its own copy.
 */
// Only the parts of the collection a run can change are copied; request
// definitions are shared, since every request is cloned before it is prepared.
const copyMutableCollectionState = (collection) => ({
  ...collection,
  root: cloneDeep(collection.root),
  ...(collection.draft ? { draft: { ...collection.draft, root: cloneDeep(collection.draft.root) } } : {}),
  globalEnvironmentVariables: cloneDeep(collection.globalEnvironmentVariables || {})
});

const createExecutionContext = ({ collection, envVars, runtimeVariables, processEnvVars, cookies }) => ({
  collection: copyMutableCollectionState(collection),
  envVars: cloneDeep(envVars || {}),
  runtimeVariables: cloneDeep(runtimeVariables || {}),
  processEnvVars: processEnvVars || {},
  cookieStore: createIsolatedCookieStore(cookies)
});

module.exports = {
  createIsolatedCookieStore,
  createExecutionContext
};
