const crypto = require('node:crypto');
const Store = require('electron-store');
const { encryptString, decryptString } = require('../utils/encryption');

const KEY_BYTES = 32;

const store = new Store({ name: 'file-store-key', clearInvalidConfig: true });

const readKey = () => {
  const wrapped = store.get('key');
  if (!wrapped) return null;
  try {
    const hex = decryptString(wrapped);
    return hex && hex.length === KEY_BYTES * 2 ? Buffer.from(hex, 'hex') : null;
  } catch (error) {
    console.error('[file-store-key] could not unwrap the file store key', error.message);
    return null;
  }
};

const getFileStoreKey = () => {
  const existing = readKey();
  if (existing) return existing;
  const key = crypto.randomBytes(KEY_BYTES);
  store.set('key', encryptString(key.toString('hex')));
  return key;
};

module.exports = { getFileStoreKey };
