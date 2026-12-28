#!/usr/bin/env node

// Generates the test CA, the server certificate and the mTLS client certificate for the HTTP/2 test server.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CERTS_DIR = path.join(__dirname, '..', 'certs');
const SERVER_DAYS = '825';

// proxied.localhost: where the proxy requests tunnel to. virtual.example: the Host-header override request.
const SERVER_ALT_NAMES = ['DNS:localhost', 'DNS:proxied.localhost', 'DNS:virtual.example', 'IP:127.0.0.1', 'IP:::1'];

const openssl = (...args) => execFileSync('openssl', args, { cwd: CERTS_DIR, stdio: ['ignore', 'pipe', 'pipe'] });

const writeConfig = (name, content) => fs.writeFileSync(path.join(CERTS_DIR, name), content);

const generateCA = () => {
  // Explicit CA extensions: LibreSSL (macOS) does not always add them by default.
  writeConfig('ca.conf', `[req]
distinguished_name = dn
x509_extensions = v3_ca
prompt = no

[dn]
CN = Bruno HTTP2 Testbed CA
O = Bruno QA

[v3_ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
`);
  openssl('genrsa', '-out', 'ca.key', '2048');
  openssl('req', '-new', '-x509', '-key', 'ca.key', '-out', 'ca.crt', '-days', '3650', '-sha256', '-config', 'ca.conf');
};

const generateServerCert = () => {
  writeConfig('server.conf', `[req]
distinguished_name = dn
prompt = no

[dn]
CN = localhost
O = Bruno QA

[v3_req]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = ${SERVER_ALT_NAMES.join(', ')}
`);
  openssl('genrsa', '-out', 'server.key', '2048');
  openssl('req', '-new', '-key', 'server.key', '-out', 'server.csr', '-config', 'server.conf');
  openssl(
    'x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial',
    '-out', 'server.crt', '-days', SERVER_DAYS, '-sha256', '-extensions', 'v3_req', '-extfile', 'server.conf'
  );
};

// Presented by the collection to the mTLS listener (opencollection.yml → clientCertificates).
const generateClientCert = () => {
  writeConfig('client.conf', `[req]
distinguished_name = dn
prompt = no

[dn]
CN = bruno-qa-client
O = Bruno QA

[v3_req]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = clientAuth
`);
  openssl('genrsa', '-out', 'client.key', '2048');
  openssl('req', '-new', '-key', 'client.key', '-out', 'client.csr', '-config', 'client.conf');
  openssl(
    'x509', '-req', '-in', 'client.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial',
    '-out', 'client.crt', '-days', SERVER_DAYS, '-sha256', '-extensions', 'v3_req', '-extfile', 'client.conf'
  );
};

const verify = () => {
  // Fails (throws) if the server certificate does not chain to the CA.
  openssl('verify', '-CAfile', 'ca.crt', 'server.crt', 'client.crt');
};

const cleanup = () => {
  for (const file of ['ca.conf', 'server.conf', 'server.csr', 'client.conf', 'client.csr', 'ca.srl']) {
    fs.rmSync(path.join(CERTS_DIR, file), { force: true });
  }
};

const main = () => {
  fs.rmSync(CERTS_DIR, { recursive: true, force: true });
  // Owner-only: openssl/LibreSSL may otherwise create the private keys readable by other users.
  fs.mkdirSync(CERTS_DIR, { recursive: true, mode: 0o700 });

  generateCA();
  generateServerCert();
  generateClientCert();
  verify();
  for (const key of ['ca.key', 'server.key', 'client.key']) fs.chmodSync(path.join(CERTS_DIR, key), 0o600);
  cleanup();

  console.log(`HTTP/2 testbed certificates written to ${CERTS_DIR}:`);
  console.log(fs.readdirSync(CERTS_DIR).map((f) => `  ${f}`).join('\n'));
};

try {
  main();
} catch (error) {
  console.error('Failed to generate HTTP/2 testbed certificates:', error.stderr ? error.stderr.toString() : error.message);
  process.exit(1);
}
