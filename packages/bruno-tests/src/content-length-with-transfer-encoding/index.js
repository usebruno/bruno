const express = require('express');
const router = express.Router();

const body = '{"hello":"world"}';
const chunkedBody = `${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`;

// Writes the exact response bytes and closes the connection
const sendRaw = (raw) => (req, res) => {
  req.socket.end(raw);
};

router.get('/transfer-encoding-first', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n${chunkedBody}`
));

router.get('/server-error', sendRaw(
  `HTTP/1.1 500 Internal Server Error\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n${chunkedBody}`
));

router.get('/redirect', sendRaw(
  `HTTP/1.1 302 Found\r\nLocation: /api/content-length-with-transfer-encoding/transfer-encoding-first\r\nTransfer-Encoding: chunked\r\nContent-Length: ${body.length}\r\n\r\n0\r\n\r\n`
));

router.get('/uppercase-header-names', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTRANSFER-ENCODING: chunked\r\nCONTENT-LENGTH: 5\r\n\r\n${chunkedBody}`
));

router.get('/lowercase-header-names', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\ntransfer-encoding: chunked\r\ncontent-length: 5\r\n\r\n${chunkedBody}`
));

const transferEncodings = {
  'gzip-then-chunked': ['gzip, chunked', chunkedBody],
  'chunked-then-gzip': ['chunked, gzip', body],
  'gzip-only': ['gzip', body],
  'compress-only': ['compress', body],
  'deflate-only': ['deflate', body],
  'identity-only': ['identity', body]
};

router.get('/transfer-encoding/:name', (req, res) => {
  const [value, payload] = transferEncodings[req.params.name];
  sendRaw(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: ${value}\r\nContent-Length: 5\r\n\r\n${payload}`)(req, res);
});

module.exports = router;
