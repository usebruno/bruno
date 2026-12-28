import { isChristmasSeason } from './christmas';

describe('isChristmasSeason', () => {
  it('should be christmas season through december', () => {
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 25))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 31))).toBe(true);
  });

  it('should be christmas season until the fifteenth of january', () => {
    expect(isChristmasSeason(new Date(2027, 0, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 15))).toBe(true);
  });

  it('should not be christmas season outside the window', () => {
    expect(isChristmasSeason(new Date(2027, 0, 16))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 5, 15))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false);
  });
});
