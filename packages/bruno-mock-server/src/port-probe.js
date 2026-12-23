const http = require('http');
const net = require('net');
const { ALL_INTERFACES_HOSTS, LOCALHOST_IPV4, MOCK_SERVER_HEADER_PREFIX } = require('./constants');

const PROBE_TIMEOUT_MS = 250;

const isValidPort = (port) => Number.isInteger(port) && port >= 1 && port <= 65535;

const getProbeHost = (host) => (!host || ALL_INTERFACES_HOSTS.includes(host) ? LOCALHOST_IPV4 : host);

// Connect, not bind: on macOS bind(127.0.0.1) succeeds even when another process holds *:port.
const isPortListening = (host, port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: getProbeHost(host) });
  let settled = false;
  const finish = (listening) => {
    if (settled) {
      return;
    }
    settled = true;
    socket.removeAllListeners();
    socket.destroy();
    resolve(listening);
  };

  socket.setTimeout(PROBE_TIMEOUT_MS);
  socket.once('connect', () => finish(true));
  socket.once('timeout', () => finish(false));
  socket.once('error', () => finish(false));
});

const decodeMockServerName = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

// OPTIONS * asks a server to describe itself, so it is safe to send at an unknown program's port.
const identifyMockOnPort = (host, port) => new Promise((resolve) => {
  const request = http.request({
    host: getProbeHost(host),
    port,
    method: 'OPTIONS',
    path: '*',
    agent: false,
    timeout: PROBE_TIMEOUT_MS
  });
  const finish = (name) => {
    request.destroy();
    resolve(name);
  };

  request.on('response', (response) => {
    const server = response.headers.server || '';
    finish(server.startsWith(MOCK_SERVER_HEADER_PREFIX)
      ? decodeMockServerName(server.slice(MOCK_SERVER_HEADER_PREFIX.length))
      : null);
  });
  request.on('error', () => finish(null));
  request.on('timeout', () => finish(null));
  request.end();
});

module.exports = {
  PROBE_TIMEOUT_MS,
  getProbeHost,
  identifyMockOnPort,
  isPortListening,
  isValidPort
};
