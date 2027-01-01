jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  toast.loading = jest.fn();
  toast.custom = jest.fn();
  toast.promise = jest.fn();
  toast.dismiss = jest.fn();
  toast.remove = jest.fn();
  return { __esModule: true, default: toast };
});

import toast from 'react-hot-toast';
import notify, { durationFor, TOAST_DURATIONS } from './index';

describe('notify', () => {
  afterEach(() => {
    delete window.isPlaywright;
  });

  describe('durationFor', () => {
    it('gives errors a longer lifetime than successes', () => {
      expect(durationFor('error')).toBeGreaterThan(durationFor('success'));
    });

    it('keeps loading toasts up until they are dismissed', () => {
      expect(durationFor('loading')).toBe(Infinity);
    });

    it('lets an explicit duration win over the severity default', () => {
      expect(durationFor('error', 1000)).toBe(1000);
    });

    it('falls back to the blank duration for an unknown type', () => {
      expect(durationFor('mystery')).toBe(TOAST_DURATIONS.blank);
    });

    it('shortens everything but loading under playwright', () => {
      window.isPlaywright = true;
      expect(durationFor('error')).toBe(500);
      expect(durationFor('loading')).toBe(Infinity);
    });
  });

  describe('severity defaults', () => {
    it('applies the error duration', () => {
      notify.error('boom');
      expect(toast.error).toHaveBeenCalledWith('boom', { duration: TOAST_DURATIONS.error });
    });

    it('preserves caller options while filling in the duration', () => {
      notify.success('saved', { id: 'save' });
      expect(toast.success).toHaveBeenCalledWith('saved', { id: 'save', duration: TOAST_DURATIONS.success });
    });

    it('does not override a caller supplied duration', () => {
      notify.success('saved', { duration: 10 });
      expect(toast.success).toHaveBeenCalledWith('saved', { duration: 10 });
    });

    it('is callable like the react-hot-toast default export', () => {
      notify('plain');
      expect(toast).toHaveBeenCalledWith('plain', { duration: TOAST_DURATIONS.blank });
    });

    it('renders a warning with an icon', () => {
      notify.warning('careful');
      expect(toast).toHaveBeenCalledWith('careful', { icon: '⚠️', duration: TOAST_DURATIONS.blank });
    });
  });

  describe('batch', () => {
    const ok = { ok: true };
    const failed = { ok: false };

    it('raises nothing for an empty batch', () => {
      expect(notify.batch([])).toBeUndefined();
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('collapses an all-success batch into one toast', () => {
      notify.batch([ok, ok, ok], { success: (count) => `${count} requests deleted` });
      expect(toast.success).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith('3 requests deleted', expect.anything());
    });

    it('collapses an all-failure batch into one error', () => {
      notify.batch([failed, failed], { failure: (count) => `Failed to delete ${count} requests` });
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith('Failed to delete 2 requests', expect.anything());
    });

    it('reports a partial batch as a warning naming both counts', () => {
      notify.batch([ok, failed, ok]);
      expect(toast).toHaveBeenCalledWith('2 updated, 1 failed', expect.objectContaining({ icon: '⚠️' }));
    });

    it('treats a result without an ok flag as a failure', () => {
      notify.batch([undefined, null, {}]);
      expect(toast.error).toHaveBeenCalledWith('Failed to update 3 items', expect.anything());
    });

    it('pluralizes the default message on count', () => {
      notify.batch([ok]);
      expect(toast.success).toHaveBeenCalledWith('1 item updated', expect.anything());
    });
  });
});
