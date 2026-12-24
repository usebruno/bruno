// Writes the generated request-body fixtures the collection sends (gitignored; too large to commit).
const fs = require('node:fs');
const path = require('node:path');

const FIXTURES_DIR = path.join(__dirname, '..', '..', 'collection', 'fixtures');

const deterministicBytes = (n) => {
  const buf = Buffer.allocUnsafe(n);
  for (let i = 0; i < n; i++) buf[i] = (i * 31 + 7) & 0xff;
  return buf;
};

fs.mkdirSync(FIXTURES_DIR, { recursive: true });
fs.writeFileSync(path.join(FIXTURES_DIR, 'random-1mb.bin'), deterministicBytes(1024 * 1024));
console.log(`HTTP/2 testbed fixtures written to ${FIXTURES_DIR}`);
