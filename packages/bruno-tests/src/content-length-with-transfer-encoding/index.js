const express = require('express');
const router = express.Router();

const body = '{"hello":"world"}';
const chunkedBody = `${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`;

// Writes exact response bytes (header order, casing, 1xx, bare line endings) and closes the connection
const sendRaw = (raw) => (req, res) => {
  req.socket.end(raw);
};

let nextConnectionId = 1;
let nextRequestNumber = 1;
const connectionIds = new WeakMap();

// Body names the connection that served the request, so a client can tell a reused connection from a new one
const connectionReport = (req) => {
  if (!connectionIds.has(req.socket)) {
    connectionIds.set(req.socket, nextConnectionId++);
  }
  return JSON.stringify({ connection: connectionIds.get(req.socket), request: nextRequestNumber++ });
};

router.get('/connection-id', (req, res) => {
  res.type('application/json').send(connectionReport(req));
});

// Keeps the connection open, unlike the raw routes, so connection reuse after this response can be tested
router.get('/connection-id-both-headers', (req, res) => {
  const report = connectionReport(req);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(report),
    'Transfer-Encoding': 'chunked'
  });
  res.end(report);
});

router.get('/transfer-encoding-first', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n${chunkedBody}`
));

router.get('/content-length-first', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nTransfer-Encoding: chunked\r\n\r\n${chunkedBody}`
));

router.get('/lowercase-names', sendRaw(
  `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\ntransfer-encoding: chunked\r\n\r\n${chunkedBody}`
));

router.get('/server-error', sendRaw(
  `HTTP/1.1 500 Internal Server Error\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n${chunkedBody}`
));

router.get('/redirect', sendRaw(
  `HTTP/1.1 302 Found\r\nLocation: /api/content-length-with-transfer-encoding/content-length-first\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n0\r\n\r\n`
));

router.get('/continue-first', sendRaw(
  `HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n${chunkedBody}`
));

router.get('/identity-encoding', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: identity\r\nContent-Length: ${body.length}\r\n\r\n${body}`
));

router.get('/bare-line-endings', sendRaw(
  `HTTP/1.1 200 OK\nContent-Type: application/json\nTransfer-Encoding: chunked\nContent-Length: ${body.length}\n\n${chunkedBody}`
));

router.get('/content-length-only', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`
));

router.get('/transfer-encoding-only', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n${chunkedBody}`
));

module.exports = router;
