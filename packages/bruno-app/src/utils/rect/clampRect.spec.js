import { clampRect } from './index';

describe('clampRect', () => {
  it('clamps within bounds', () => {
    const rect = { x: 10, y: 10, width: 100, height: 100 };
    const bounds = { x: 0, y: 0, w: 200, h: 200 };
    expect(clampRect(rect, bounds)).toEqual({ x: 10, y: 10, width: 100, height: 100 });
  });

  it('extends beyond bounds', () => {
    const rect = { x: -5, y: -5, width: 50, height: 50 };
    const bounds = { x: 0, y: 0, w: 200, h: 200 };
    expect(clampRect(rect, bounds)).toEqual({ x: 0, y: 0, width: 55, height: 55 });
  });
});
