const http = require('http');
const os = require('os');
const dns = require('dns').promises;
const { shell } = require('electron');
const { registerOauth2AuthorizationRequest, rejectOauth2AuthorizationRequest, handleOauth2ProtocolUrl } = require('../../utils/oauth2-protocol-handler');

const getLocalAddresses = () => {
  const addrs = new Set(['127.0.0.1', '::1']);
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const { address } of iface) {
      addrs.add(address);
    }
  }
  return addrs;
};

const isLocalAddress = async (hostname) => {
  const localAddrs = getLocalAddresses();
  // Direct IP match
  if (localAddrs.has(hostname.replace(/^\[|\]$/g, ''))) return true;
  // DNS lookup
  try {
    const { address } = await dns.lookup(hostname);
    return localAddrs.has(address);
  } catch {
    return false;
  }
};

const authorizeUserInSystemBrowser = ({ authorizeUrl, callbackUrl, grantType = 'authorization_code', expectedState = null, spawnLocalhostListener = false }) => {
  return new Promise((resolve, reject) => {
    const authorizationUrlObj = new URL(authorizeUrl);
    authorizationUrlObj.searchParams.set('redirect_uri', callbackUrl);
    const modifiedAuthorizeUrl = authorizationUrlObj.toString();

    const timeout = setTimeout(() => {
      rejectOauth2AuthorizationRequest(new Error('Authorization timeout'));
    }, 5 * 60 * 1000);

    const debugInfo = { data: [] };

    const authorizationRequest = {
      request: { url: modifiedAuthorizeUrl, method: 'GET', headers: {}, error: null },
      response: { headers: {}, status: null, statusText: null, error: null },
      fromCache: false,
      completed: false
    };

    debugInfo.data.push(authorizationRequest);

    const wrappedResolve = (value) => {
      clearTimeout(timeout);
      if (grantType === 'implicit') {
        resolve({ implicitTokens: value, debugInfo });
      } else {
        resolve({ authorizationCode: value, debugInfo });
      }
    };

    const wrappedReject = (error) => {
      clearTimeout(timeout);
      reject(error);
    };

    // Spawn a localhost HTTP listener if the callback URL targets localhost
    if (spawnLocalhostListener) {
      const callbackUrlObj = new URL(callbackUrl);
      const isHttp = callbackUrlObj.protocol === 'http:';

      let server = null;
      const wrappedRejectWithCleanup = (error) => {
        if (server) server.close();
        wrappedReject(error);
      };

      registerOauth2AuthorizationRequest(wrappedResolve, wrappedRejectWithCleanup, debugInfo, expectedState);

      isLocalAddress(callbackUrlObj.hostname).then((isLocal) => {
        if (!isHttp || !isLocal) {
          rejectOauth2AuthorizationRequest(
            new Error('Localhost listener requires an http:// callback URL resolving to a local network address')
          );
          return;
        }

        const port = parseInt(callbackUrlObj.port || '80', 10);
        const bindAddress = callbackUrlObj.hostname.replace(/^\[|\]$/g, '');

        server = http.createServer();

        const listenServer = () =>
          new Promise((res, rej) => {
            server.once('error', rej);
            server.listen(port, bindAddress, res);
          });

        const waitForCallback = () =>
          new Promise((res, rej) => {
            server.on('request', (req, httpRes) => {
              const reqUrl = new URL(req.url, `http://localhost:${port}`);
              const hasCode = reqUrl.searchParams.has('code') || reqUrl.searchParams.has('access_token');

              if (hasCode || (reqUrl.pathname === '/oauth2-callback' && (reqUrl.searchParams.size > 0 || req.url.includes('#')))) {
                httpRes.writeHead(200, { 'Content-Type': 'text/html' });
                httpRes.end('<html><body><p>Authentication complete. You can close this tab.</p></body></html>');
                // If access_token came via query params (forwarded from hash by the redirect page),
                // reconstruct the URL with a proper hash so handleOauth2ProtocolUrl finds it there.
                const accessToken = reqUrl.searchParams.get('access_token');
                const callbackResolved = accessToken
                  ? `http://localhost:${port}/#${reqUrl.searchParams.toString()}`
                  : `http://localhost:${port}${req.url}`;
                res(callbackResolved);
                return;
              }

              // First hit without params: serve JS page that re-forwards the hash (implicit flow)
              httpRes.writeHead(200, { 'Content-Type': 'text/html' });
              httpRes.end(`<!DOCTYPE html><html><body>
<p>Completing authentication...</p>
<script>
  var params = location.search || ('?' + location.hash.substring(1));
  fetch('/oauth2-callback' + params).then(function() {
    document.body.innerHTML = '<p>Authentication complete. You can close this tab.</p>';
  });
</script>
</body></html>`);
            });

            server.once('error', rej);
          });

        listenServer()
          .then(() => Promise.all([shell.openExternal(modifiedAuthorizeUrl), waitForCallback()]))
          .then(([, callbackUrl]) => handleOauth2ProtocolUrl(callbackUrl))
          .catch((error) => rejectOauth2AuthorizationRequest(error))
          .finally(() => server.close());
      });

      return;
    }

    shell.openExternal(modifiedAuthorizeUrl).catch((error) => {
      rejectOauth2AuthorizationRequest(error);
    });
  });
};

module.exports = { authorizeUserInSystemBrowser };
