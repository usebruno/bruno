/**
 * Which sandbox libraries a script needs, read from its text.
 *
 * Errs on loading too much: a name that appears anywhere (even in a comment)
 * loads its library, and anything that could pull in code we can't see (local
 * modules, dynamic `require`, `eval`) loads all of them.
 */
const LIBRARY_CODE = {
  'chai': () => require('./libs/chai'),
  'buffer': () => require('./libs/buffer'),
  'moment': () => require('./libs/moment'),
  'btoa-atob': () => require('./libs/btoa-atob'),
  'crypto-js': () => require('./libs/crypto-js'),
  'tv4': () => require('./libs/tv4'),
  'ajv': () => require('./libs/ajv')
};

const PATTERNS = {
  'chai': /\b(expect|assert|chai|should)\b|\.to\.|jsonSchema|jsonBody/,
  'buffer': /\bBuffer\b|['"]buffer['"]/,
  'moment': /\bmoment\b/,
  'btoa-atob': /\b(btoa|atob)\b/,
  'crypto-js': /crypto-js|CryptoJS/,
  'tv4': /\btv4\b/,
  'ajv': /\b(ajv|Ajv|addFormats)\b|ajv-formats|jsonSchema/
};

// Code we can't read ahead: local or computed requires, eval, Function, indirect global access.
const OPAQUE = /require\s*\(\s*(?!['"][\w@-][\w@/.-]*['"]\s*\))|require\s*\(\s*['"](\.|\/)|\beval\s*\(|\bFunction\s*\(|globalThis\s*\[|bru\.cwd\b/;

const ALL = Object.keys(LIBRARY_CODE);

const librariesFor = (script) => {
  const text = String(script || '');
  if (OPAQUE.test(text)) return ALL;
  return ALL.filter((name) => PATTERNS[name].test(text));
};

const cache = new Map();
const libraryCode = (name) => {
  if (!cache.has(name)) cache.set(name, LIBRARY_CODE[name]());
  return cache.get(name);
};

// The test helper (test(), expect plugins) is only needed when the script can call it.
const usesTestHelper = (script) => /\b(test|expect|assert)\b|jsonSchema|jsonBody/.test(String(script || '')) || OPAQUE.test(String(script || ''));

module.exports = { ALL, librariesFor, libraryCode, usesTestHelper };
