const fs = require('node:fs');
const path = require('node:path');
const http2 = require('node:http2');

const PORT = 8443;
const CERTS_DIR = path.join(__dirname, 'certs');
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const sendJson = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const handle = (req, res) => {
  const { pathname } = new URL(req.url, 'https://localhost');

  if (pathname === '/') {
    return sendJson(res, 200, { protocol: req.httpVersion });
  }

  if (pathname === '/echo') {
    return sendJson(res, 200, {
      method: req.method,
      path: req.url,
      protocol: req.httpVersion,
      headers: req.headers
    });
  }

  return sendJson(res, 404, { error: 'no such route', path: pathname });
};

// h2 and HTTP/1.1, negotiated via ALPN.
const server = http2.createSecureServer(
  {
    key: fs.readFileSync(path.join(CERTS_DIR, 'server.key')),
    cert: fs.readFileSync(path.join(CERTS_DIR, 'server.crt')),
    allowHTTP1: true
  },
  handle
);

// Listen on every interface so both 127.0.0.1 and [::1] work, but only accept local connections.
server.prependListener('connection', (socket) => {
  if (!LOOPBACK_ADDRESSES.has(socket.remoteAddress)) socket.destroy();
});

server.on('error', (err) => {
  console.error(`failed to listen on ${PORT}: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, () => console.log(`HTTP/2 test server listening on https://localhost:${PORT}`));
