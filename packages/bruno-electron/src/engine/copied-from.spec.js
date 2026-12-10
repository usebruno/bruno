const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { copies } = require('./copied-from.json');

const sha256 = (file) => crypto
  .createHash('sha256')
  .update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
  .digest('hex');

// The engine keeps copies of these desktop modules. When an original changes,
// the same change must be made to its copy, then the hash below updated.
describe('engine copies of desktop modules', () => {
  it.each(copies)('$copy matches the version of $source it was copied from', ({ copy, source, sourceSha256, kind }) => {
    const current = sha256(path.join(__dirname, source));
    if (current !== sourceSha256) {
      const action = kind === 'port'
        ? `Check whether the change affects the HTTP request pipeline and, if so, port it to engine/${copy}`
        : `Apply the same change to engine/${copy}`;
      throw new Error(`${source} changed after it was copied into engine/${copy}. ${action}, then set its sourceSha256 in engine/copied-from.json to ${current}.`);
    }
  });
});
