import { getContextMenuPosition } from './contextMenu';

describe('getContextMenuPosition', () => {
  it('returns the pointer position of a contextmenu event', () => {
    expect(getContextMenuPosition({ clientX: 120, clientY: 80 })).toEqual({ x: 120, y: 80 });
  });

  it('returns a position on a viewport edge', () => {
    expect(getContextMenuPosition({ clientX: 0, clientY: 80 })).toEqual({ x: 0, y: 80 });
  });

  it('returns undefined when a keyboard context menu reports 0, 0', () => {
    expect(getContextMenuPosition({ clientX: 0, clientY: 0 })).toBeUndefined();
  });

  it('returns undefined for missing or invalid coordinates', () => {
    expect(getContextMenuPosition(undefined)).toBeUndefined();
    expect(getContextMenuPosition({})).toBeUndefined();
    expect(getContextMenuPosition({ clientX: NaN, clientY: 10 })).toBeUndefined();
  });
});
