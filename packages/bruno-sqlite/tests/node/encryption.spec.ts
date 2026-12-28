import { randomBytes } from 'node:crypto';
import { createFileCipher } from '../../src/node/encryption';

const SEGMENT = 64 * 1024;
const HEADER = 36;
const TAG = 16;

describe('file cipher', () => {
  const key = randomBytes(32);
  const cipher = createFileCipher(key);

  it.each([
    ['an empty file', Buffer.alloc(0)],
    ['a short file', Buffer.from('{"token":"abc"}')],
    ['exactly one segment', randomBytes(SEGMENT)],
    ['several segments', randomBytes(SEGMENT * 3 + 123)]
  ])('opens %s it sealed', (_label, plaintext) => {
    expect(cipher.decrypt(cipher.encrypt(plaintext)).equals(plaintext)).toBe(true);
  });

  it('seals the same bytes differently each time and never in the clear', () => {
    const plaintext = Buffer.from('Bearer secret-token-value');
    const first = cipher.encrypt(plaintext);
    const second = cipher.encrypt(plaintext);

    expect(first.equals(second)).toBe(false);
    expect(first.includes(plaintext)).toBe(false);
    expect(first.length).toBe(HEADER + plaintext.length + TAG);
  });

  describe('refuses a file that was changed', () => {
    const plaintext = randomBytes(SEGMENT * 2 + 10);
    const sealed = () => cipher.encrypt(plaintext);
    const segmentEnd = (index: number) => HEADER + (index + 1) * (SEGMENT + TAG);

    it('with a flipped byte', () => {
      const bytes = sealed();
      bytes[HEADER + 5] ^= 0xff;
      expect(() => cipher.decrypt(bytes)).toThrow();
    });

    it('with a flipped header byte', () => {
      const bytes = sealed();
      bytes[HEADER - 1] ^= 0xff;
      expect(() => cipher.decrypt(bytes)).toThrow();
    });

    it('cut short inside a segment', () => {
      expect(() => cipher.decrypt(sealed().subarray(0, -3))).toThrow();
    });

    it('with its last segments dropped at a segment boundary', () => {
      expect(() => cipher.decrypt(sealed().subarray(0, segmentEnd(0)))).toThrow();
    });

    it('with bytes appended', () => {
      expect(() => cipher.decrypt(Buffer.concat([sealed(), Buffer.alloc(TAG + 1)]))).toThrow();
    });

    it('with two segments swapped', () => {
      const bytes = sealed();
      const first = Buffer.from(bytes.subarray(HEADER, segmentEnd(0)));
      const second = Buffer.from(bytes.subarray(segmentEnd(0), segmentEnd(1)));
      second.copy(bytes, HEADER);
      first.copy(bytes, segmentEnd(0));
      expect(() => cipher.decrypt(bytes)).toThrow();
    });
  });

  it('cannot open a file sealed with another key', () => {
    expect(() => createFileCipher(randomBytes(32)).decrypt(cipher.encrypt(Buffer.from('x')))).toThrow();
  });

  it('refuses a key of the wrong length', () => {
    expect(() => createFileCipher(randomBytes(16))).toThrow('32 bytes');
  });
});
