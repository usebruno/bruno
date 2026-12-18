const net = require('net');
const { ALL_INTERFACES_HOSTS, LOCALHOST_IPV4 } = require('./constants');

const PROBE_TIMEOUT_MS = 250;

const PORT_PROBE = {
  LISTENING: 'listening',
  CLOSED: 'closed',
  TIMED_OUT: 'timed-out',
  FAILED: 'failed'
};

const isValidPort = (port) => Number.isInteger(port) && port >= 1 && port <= 65535;

const getProbeHost = (host) => (!host || ALL_INTERFACES_HOSTS.includes(host) ? LOCALHOST_IPV4 : host);

const probePort = (host, port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: getProbeHost(host) });
  let settled = false;
  const finish = (result) => {
    if (settled) {
      return;
    }
    settled = true;
    socket.removeAllListeners();
    socket.destroy();
    resolve(result);
  };

  socket.setTimeout(PROBE_TIMEOUT_MS);
  socket.once('connect', () => finish(PORT_PROBE.LISTENING));
  socket.once('timeout', () => finish(PORT_PROBE.TIMED_OUT));
  socket.once('error', (error) => finish(error.code === 'ECONNREFUSED' ? PORT_PROBE.CLOSED : PORT_PROBE.FAILED));
});

module.exports = {
  PORT_PROBE,
  PROBE_TIMEOUT_MS,
  getProbeHost,
  isValidPort,
  probePort
};
