import { CPS, advance, countChars, glideStep, flushDeadlineMs, paceTimeline } from './pacing';

describe('pacing', () => {
  it('uses a fixed rate of 18 characters per second', () => {
    expect(CPS).toBe(18);
  });

  it('advances by characters without splitting emoji', () => {
    const text = 'a😀b';
    expect(advance(text, 0, 1)).toBe(1);
    expect(advance(text, 1, 1)).toBe(3);
    expect(advance(text, 0, 10)).toBe(text.length);
    expect(countChars(text, 0)).toBe(3);
    expect(countChars(text, 1)).toBe(2);
  });

  it('glide step is at least 1px and shrinks with distance', () => {
    expect(glideStep(0.2)).toBe(1);
    expect(glideStep(100)).toBe(22);
  });

  it('flush deadline is only slightly longer than normal typing time', () => {
    expect(flushDeadlineMs(0)).toBe(4000);
    expect(flushDeadlineMs(36)).toBe(6500);
  });

  it('tool groups stay hidden until typing reaches them, then keep their position', () => {
    const parts = [
      { type: 'text', content: 'abcde' },
      { type: 'tools', activities: [] },
      { type: 'text', content: 'fghij' }
    ];
    expect(paceTimeline(parts, 3)).toEqual([{ type: 'text', content: 'abc' }]);
    expect(paceTimeline(parts, 5).map((p) => p.type)).toEqual(['text', 'tools']);
    expect(paceTimeline(parts, 7)).toEqual([
      { type: 'text', content: 'abcde' },
      { type: 'tools', activities: [] },
      { type: 'text', content: 'fg' }
    ]);
  });
});
