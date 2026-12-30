jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: jest.fn(),
  ToastBar: () => null,
  resolveValue: (value) => value,
  useToaster: () => ({ toasts: [], handlers: {} })
}));

import { groupToasts } from './index';

const toast = (id, message, overrides = {}) => ({ id, message, type: 'error', ...overrides });

describe('groupToasts', () => {
  it('keeps distinct messages as separate groups', () => {
    const groups = groupToasts([toast('2', 'second'), toast('1', 'first')]);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.count)).toEqual([1, 1]);
  });

  it('collapses repeats of the same message into one counted group', () => {
    const groups = groupToasts([toast('3', 'boom'), toast('2', 'boom'), toast('1', 'boom')]);

    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(3);
  });

  it('keeps the newest of a group, which outlives its duplicates', () => {
    const groups = groupToasts([toast('3', 'boom'), toast('2', 'boom')]);

    expect(groups[0].toast.id).toBe('3');
  });

  it('does not merge the same text raised at different severities', () => {
    const groups = groupToasts([toast('2', 'done', { type: 'success' }), toast('1', 'done', { type: 'error' })]);

    expect(groups).toHaveLength(2);
  });

  it('never merges custom toasts, whose messages are react nodes', () => {
    const node = { type: 'div' };
    const groups = groupToasts([
      toast('2', node, { type: 'custom' }),
      toast('1', node, { type: 'custom' })
    ]);

    expect(groups).toHaveLength(2);
  });

  it('leaves a group where it is when its message repeats', () => {
    const before = groupToasts([toast('2', 'second'), toast('1', 'first')]);
    expect(before.map((group) => group.key)).toEqual(['error:second', 'error:first']);

    // 'first' is raised again, so it is now the newest toast in the store.
    const after = groupToasts([toast('3', 'first'), toast('2', 'second'), toast('1', 'first')]);

    expect(after.map((group) => group.key)).toEqual(['error:second', 'error:first']);
    expect(after[1].count).toBe(2);
  });

  it('puts a genuinely new message at the front of the pile', () => {
    const groups = groupToasts([toast('2', 'fresh'), toast('1', 'older')]);

    expect(groups[0].key).toBe('error:fresh');
  });

  it('lends a freshly raised duplicate the height its group already knows', () => {
    // The newest copy has not been measured yet; without a height ToastBar blanks it to opacity 0
    // and animates it back in, which is the flicker a repeat must not cause.
    const groups = groupToasts([toast('2', 'boom'), toast('1', 'boom', { height: 48 })]);

    expect(groups[0].toast.height).toBe(48);
    expect(groups[0].toast.id).toBe('2');
  });

  it('keeps the raw store record so the real height is still written back', () => {
    const groups = groupToasts([toast('2', 'boom'), toast('1', 'boom', { height: 48 })]);

    expect(groups[0].raw.height).toBeUndefined();
    expect(groups[0].raw.id).toBe('2');
  });

  it('leaves the height alone when the newest copy has its own', () => {
    const groups = groupToasts([toast('2', 'boom', { height: 64 }), toast('1', 'boom', { height: 48 })]);

    expect(groups[0].toast.height).toBe(64);
  });

  it('returns nothing for an empty store', () => {
    expect(groupToasts([])).toEqual([]);
  });
});
