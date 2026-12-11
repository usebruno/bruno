const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { generateCertificates } = require('../custom-ca-certs/server/helpers/certs');

const HOST = '127.0.0.1';
const COLLECTION_NAME = 'Local TLS';

const certificateErrors = {
  selfSigned: /self.signed certificate/i,
  expired: /certificate has expired/i,
  wrongHost: /hostname\/ip does not match|not in the cert(?:ificate)?'s list/i,
  unknownRoot: /self.signed certificate in certificate chain|unable to (?:get local issuer certificate|verify (?:the )?first certificate)/i,
  incompleteChain: /unable to (?:get local issuer certificate|verify (?:the )?first certificate)/i
};

function generateVariants(directory) {
  const openssl = (...args) => execFileSync('openssl', args, {
    cwd: directory,
    stdio: 'pipe',
    timeout: 30000
  });
  const write = (name, content) => fs.writeFileSync(path.join(directory, name), content);

  const leafExtensions = [
    'basicConstraints = critical,CA:FALSE',
    'keyUsage = critical,digitalSignature,keyEncipherment',
    'extendedKeyUsage = serverAuth'
  ];
  write('variants.conf', [
    '[req]',
    'distinguished_name = fixture_subject',
    '[fixture_subject]',
    'commonName = Bruno TLS fixture',
    '[matching]',
    ...leafExtensions,
    'subjectAltName = IP:127.0.0.1',
    '[wrong-host]',
    ...leafExtensions,
    'subjectAltName = DNS:wrong-host.example',
    '[intermediate]',
    'basicConstraints = critical,CA:TRUE,pathlen:0',
    'keyUsage = critical,keyCertSign,cRLSign',
    'subjectKeyIdentifier = hash',
    ''
  ].join('\n'));

  openssl(
    'req', '-new',
    '-key', 'localhost-key.pem',
    '-subj', '/CN=Bruno TLS fixture',
    '-out', 'leaf.csr'
  );
  const sign = (name, ca, extensions) => openssl(
    'x509', '-req',
    '-in', 'leaf.csr',
    '-CA', `${ca}-cert.pem`,
    '-CAkey', `${ca}-key.pem`,
    '-CAcreateserial',
    '-days', '30',
    '-extfile', 'variants.conf',
    '-extensions', extensions,
    '-out', `${name}.pem`
  );

  openssl(
    'x509', '-req',
    '-in', 'leaf.csr',
    '-signkey', 'localhost-key.pem',
    '-days', '30',
    '-extfile', 'variants.conf',
    '-extensions', 'matching',
    '-out', 'self-signed.pem'
  );
  sign('wrong-host', 'ca', 'wrong-host');

  openssl(
    'req', '-new', '-x509',
    '-newkey', 'rsa:2048',
    '-nodes',
    '-days', '30',
    '-config', 'variants.conf',
    '-extensions', 'intermediate',
    '-subj', '/CN=Bruno untrusted test CA',
    '-keyout', 'unknown-key.pem',
    '-out', 'unknown-cert.pem'
  );
  sign('unknown-leaf', 'unknown', 'matching');

  openssl(
    'req', '-new',
    '-newkey', 'rsa:2048',
    '-nodes',
    '-subj', '/CN=Bruno intermediate test CA',
    '-keyout', 'intermediate-key.pem',
    '-out', 'intermediate.csr'
  );
  openssl(
    'x509', '-req',
    '-in', 'intermediate.csr',
    '-CA', 'ca-cert.pem',
    '-CAkey', 'ca-key.pem',
    '-CAcreateserial',
    '-days', '30',
    '-extfile', 'variants.conf',
    '-extensions', 'intermediate',
    '-out', 'intermediate-cert.pem'
  );
  sign('intermediate-leaf', 'intermediate', 'matching');

  write('index.txt', '');
  write('serial', '01\n');
  write('expired.conf', [
    '[ca]',
    'default_ca = fixture',
    '[fixture]',
    'database = index.txt',
    'serial = serial',
    'new_certs_dir = .',
    'certificate = ca-cert.pem',
    'private_key = ca-key.pem',
    'default_md = sha256',
    'policy = subject',
    '[subject]',
    'commonName = supplied',
    ''
  ].join('\n'));
  openssl(
    'ca', '-batch',
    '-config', 'expired.conf',
    '-extfile', 'variants.conf',
    '-extensions', 'matching',
    '-startdate', '20200101000000Z',
    '-enddate', '20210101000000Z',
    '-in', 'leaf.csr',
    '-out', 'expired.pem',
    '-notext'
  );
}

async function startTlsFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-tls-'));
  const servers = [];
  const close = async () => {
    await Promise.all(servers.map((server) => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    })));
    fs.rmSync(directory, { recursive: true, force: true });
  };

  try {
    generateCertificates(directory);
    generateVariants(directory);
    const read = (name) => fs.readFileSync(path.join(directory, name), 'utf8');
    const key = read('localhost-key.pem');
    const certificates = {
      trusted: read('localhost-cert.pem'),
      selfSigned: read('self-signed.pem'),
      expired: read('expired.pem'),
      wrongHost: read('wrong-host.pem'),
      unknownRoot: read('unknown-leaf.pem') + read('unknown-cert.pem'),
      incompleteChain: read('intermediate-leaf.pem'),
      completeChain: read('intermediate-leaf.pem') + read('intermediate-cert.pem')
    };
    const endpoints = {};
    const hits = {};
    for (const [name, cert] of Object.entries(certificates)) {
      hits[name] = 0;
      const server = https.createServer({ key, cert }, (_request, response) => {
        hits[name]++;
        response.end(name);
      });
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, HOST, resolve);
      });
      endpoints[name] = `https://${HOST}:${server.address().port}`;
    }

    return {
      endpoints,
      hits,
      caPath: path.join(directory, 'ca-cert.pem'),
      unknownCaPath: path.join(directory, 'unknown-cert.pem'),
      close
    };
  } catch (error) {
    await close();
    throw error;
  }
}

function writeCollection(directory, endpoints, names) {
  fs.writeFileSync(path.join(directory, 'bruno.json'), JSON.stringify({
    version: '1',
    name: COLLECTION_NAME,
    type: 'collection',
    ignore: ['node_modules', '.git']
  }));

  for (const [index, name] of names.entries()) {
    assert.ok(endpoints[name], `Missing endpoint for ${name}`);
    const request = [
      'meta {',
      `  name: ${name}`,
      '  type: http',
      `  seq: ${index + 1}`,
      '}',
      '',
      'get {',
      `  url: ${endpoints[name]}`,
      '  body: none',
      '  auth: none',
      '}',
      '',
      'assert {',
      '  res.status: eq 200',
      `  res.body: eq ${name}`,
      '}',
      ''
    ].join('\n');
    fs.writeFileSync(path.join(directory, `${name}.bru`), request);
  }
}

module.exports = { COLLECTION_NAME, certificateErrors, startTlsFixture, writeCollection };
