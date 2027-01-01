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
    ['several segments', randomBytes(SEGMENT * 3 + 123)],
    ['more segments than it handles between yields', randomBytes(SEGMENT * 40 + 7)]
  ])('opens %s it sealed', async (_label, plaintext) => {
    expect((await cipher.decrypt(await cipher.encrypt(plaintext))).equals(plaintext)).toBe(true);
  });

  it('seals the same bytes differently each time and never in the clear', async () => {
    const plaintext = Buffer.from('Bearer secret-token-value');
    const first = await cipher.encrypt(plaintext);
    const second = await cipher.encrypt(plaintext);

    expect(first.equals(second)).toBe(false);
    expect(first.includes(plaintext)).toBe(false);
    expect(first.length).toBe(HEADER + plaintext.length + TAG);
  });

  describe('lets other work run', () => {
    const otherWorkRanBefore = async (task: () => Promise<unknown>) => {
      let ran = false;
      setImmediate(() => {
        ran = true;
      });
      await task();
      return ran;
    };

    it('while it seals and opens a large file', async () => {
      const plaintext = randomBytes(SEGMENT * 40);
      const sealed = await cipher.encrypt(plaintext);

      expect(await otherWorkRanBefore(() => cipher.encrypt(plaintext))).toBe(true);
      expect(await otherWorkRanBefore(() => cipher.decrypt(sealed))).toBe(true);
    });

    it('only after a small file is done', async () => {
      const plaintext = randomBytes(SEGMENT * 4);
      const sealed = await cipher.encrypt(plaintext);

      expect(await otherWorkRanBefore(() => cipher.encrypt(plaintext))).toBe(false);
      expect(await otherWorkRanBefore(() => cipher.decrypt(sealed))).toBe(false);
    });
  });

  describe('refuses a file that was changed', () => {
    const plaintext = randomBytes(SEGMENT * 2 + 10);
    const sealed = () => cipher.encrypt(plaintext);
    const segmentEnd = (index: number) => HEADER + (index + 1) * (SEGMENT + TAG);

    it('with a flipped byte', async () => {
      const bytes = await sealed();
      bytes[HEADER + 5] ^= 0xff;
      await expect(cipher.decrypt(bytes)).rejects.toThrow();
    });

    it('with a flipped header byte', async () => {
      const bytes = await sealed();
      bytes[HEADER - 1] ^= 0xff;
      await expect(cipher.decrypt(bytes)).rejects.toThrow();
    });

    it('cut short inside a segment', async () => {
      await expect(cipher.decrypt((await sealed()).subarray(0, -3))).rejects.toThrow();
    });

    it('with its last segments dropped at a segment boundary', async () => {
      await expect(cipher.decrypt((await sealed()).subarray(0, segmentEnd(0)))).rejects.toThrow();
    });

    it('with bytes appended', async () => {
      await expect(cipher.decrypt(Buffer.concat([await sealed(), Buffer.alloc(TAG + 1)]))).rejects.toThrow();
    });

    it('with two segments swapped', async () => {
      const bytes = await sealed();
      const first = Buffer.from(bytes.subarray(HEADER, segmentEnd(0)));
      const second = Buffer.from(bytes.subarray(segmentEnd(0), segmentEnd(1)));
      second.copy(bytes, HEADER);
      first.copy(bytes, segmentEnd(0));
      await expect(cipher.decrypt(bytes)).rejects.toThrow();
    });
  });

  it('cannot open a file sealed with another key', async () => {
    await expect(createFileCipher(randomBytes(32)).decrypt(await cipher.encrypt(Buffer.from('x')))).rejects.toThrow();
  });

  it('refuses a key of the wrong length', () => {
    expect(() => createFileCipher(randomBytes(16))).toThrow('32 bytes');
  });
});
