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

router.get('/content-length-only', sendRaw(
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`
));

module.exports = router;
