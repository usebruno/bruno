import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const MAGIC = Buffer.from('BRUNOENC');
const VERSION = 1;
const SEGMENT_SIZE = 64 * 1024;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const NONCE_PREFIX_BYTES = 7;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + 4 + SALT_BYTES + NONCE_PREFIX_BYTES;
const KEY_INFO = Buffer.from('bruno-file-store');

export type FileCipher = {
  encrypt: (plaintext: Uint8Array) => Buffer;
  decrypt: (sealed: Uint8Array) => Buffer;
};

export const isEncrypted = (bytes: Uint8Array): boolean =>
  bytes.length >= MAGIC.length && Buffer.from(bytes.buffer, bytes.byteOffset, MAGIC.length).equals(MAGIC);

const segmentNonce = (prefix: Buffer, index: number, isLast: boolean): Buffer => {
  const nonce = Buffer.alloc(NONCE_PREFIX_BYTES + 5);
  prefix.copy(nonce, 0);
  nonce.writeUInt32BE(index, NONCE_PREFIX_BYTES);
  nonce.writeUInt8(isLast ? 1 : 0, NONCE_PREFIX_BYTES + 4);
  return nonce;
};

const fileKey = (key: Buffer, salt: Buffer): Buffer => Buffer.from(hkdfSync('sha256', key, salt, KEY_INFO, KEY_BYTES));

export const createFileCipher = (key: Uint8Array): FileCipher => {
  if (key.length !== KEY_BYTES) {
    throw new Error(`the file store key must be ${KEY_BYTES} bytes`);
  }
  const masterKey = Buffer.from(key);

  const encrypt = (plaintext: Uint8Array): Buffer => {
    const input = Buffer.from(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength);
    const salt = randomBytes(SALT_BYTES);
    const prefix = randomBytes(NONCE_PREFIX_BYTES);
    const header = Buffer.alloc(HEADER_BYTES);
    MAGIC.copy(header, 0);
    header.writeUInt8(VERSION, MAGIC.length);
    header.writeUInt32BE(SEGMENT_SIZE, MAGIC.length + 1);
    salt.copy(header, MAGIC.length + 5);
    prefix.copy(header, MAGIC.length + 5 + SALT_BYTES);

    const segmentKey = fileKey(masterKey, salt);
    const segmentCount = Math.max(1, Math.ceil(input.length / SEGMENT_SIZE));
    const sealed: Buffer[] = [header];
    for (let index = 0; index < segmentCount; index += 1) {
      const isLast = index === segmentCount - 1;
      const cipher = createCipheriv('aes-256-gcm', segmentKey, segmentNonce(prefix, index, isLast));
      cipher.setAAD(header);
      sealed.push(cipher.update(input.subarray(index * SEGMENT_SIZE, (index + 1) * SEGMENT_SIZE)), cipher.final(), cipher.getAuthTag());
    }
    return Buffer.concat(sealed);
  };

  const decrypt = (data: Uint8Array): Buffer => {
    const input = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (input.length < HEADER_BYTES + TAG_BYTES || !isEncrypted(input)) {
      throw new Error('not an encrypted file');
    }
    const version = input.readUInt8(MAGIC.length);
    if (version !== VERSION) {
      throw new Error(`unsupported encrypted file version: ${version}`);
    }
    const segmentSize = input.readUInt32BE(MAGIC.length + 1);
    const header = input.subarray(0, HEADER_BYTES);
    const salt = header.subarray(MAGIC.length + 5, MAGIC.length + 5 + SALT_BYTES);
    const prefix = header.subarray(MAGIC.length + 5 + SALT_BYTES);
    const segmentKey = fileKey(masterKey, salt);

    const plain: Buffer[] = [];
    let offset = HEADER_BYTES;
    for (let index = 0; offset < input.length; index += 1) {
      const end = Math.min(offset + segmentSize + TAG_BYTES, input.length);
      if (end - offset < TAG_BYTES) {
        throw new Error('encrypted file is truncated');
      }
      const isLast = end === input.length;
      const decipher = createDecipheriv('aes-256-gcm', segmentKey, segmentNonce(prefix, index, isLast));
      decipher.setAAD(header);
      decipher.setAuthTag(input.subarray(end - TAG_BYTES, end));
      plain.push(decipher.update(input.subarray(offset, end - TAG_BYTES)), decipher.final());
      offset = end;
    }
    return Buffer.concat(plain);
  };

  return { encrypt, decrypt };
};
