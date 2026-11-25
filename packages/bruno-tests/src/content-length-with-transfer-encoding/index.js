const express = require('express');
const router = express.Router();

const body = '{"hello":"world"}';
const chunkedBody = `${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`;

// Express never sends both headers, so each route writes the raw response bytes straight to the socket
const sendRaw = (raw) => (req, res) => {
  req.socket.end(raw);
};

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
