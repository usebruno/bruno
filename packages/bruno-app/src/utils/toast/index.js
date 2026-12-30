import toast from 'react-hot-toast';
import { isPlaywright } from 'utils/common';

// Severity drives lifetime: a 2s error is unreadable when the message is a file path or a stack.
export const TOAST_DURATIONS = {
  blank: 4000,
  success: 2500,
  error: 6000,
  loading: Infinity
};

export const durationFor = (type, override) => {
  if (override !== undefined) return override;
  if (type === 'loading') return Infinity;
  if (isPlaywright()) return 500;
  return TOAST_DURATIONS[type] ?? TOAST_DURATIONS.blank;
};

const withDefaults = (type, options = {}) => ({
  ...options,
  duration: durationFor(type, options.duration)
});

const pluralize = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const DEFAULT_BATCH_MESSAGES = {
  success: (count) => `${pluralize(count, 'item')} updated`,
  failure: (count) => `Failed to update ${pluralize(count, 'item')}`,
  partial: (succeeded, failed) => `${succeeded} updated, ${failed} failed`
};

/**
 * Drop-in replacement for the `react-hot-toast` default export, with per-severity durations.
 * Callable so `import toast from 'utils/toast'` swaps in without touching the call site.
 */
const notify = (message, options) => toast(message, withDefaults('blank', options));

notify.success = (message, options) => toast.success(message, withDefaults('success', options));
notify.error = (message, options) => toast.error(message, withDefaults('error', options));
notify.loading = (message, options) => toast.loading(message, withDefaults('loading', options));
notify.warning = (message, options) => toast(message, { icon: '⚠️', ...withDefaults('blank', options) });
notify.custom = (message, options) => toast.custom(message, options);
notify.promise = (promise, messages, options) => toast.promise(promise, messages, options);
notify.dismiss = (toastId) => toast.dismiss(toastId);
notify.remove = (toastId) => toast.remove(toastId);

/**
 * Collapses a bulk operation into one toast instead of one per item. `results` is an array of
 * settled outcomes — anything with a falsy `ok` counts as a failure.
 */
notify.batch = (results = [], messages = {}) => {
  const { success, failure, partial } = { ...DEFAULT_BATCH_MESSAGES, ...messages };
  const total = results.length;
  if (!total) return undefined;

  const failed = results.filter((result) => !result?.ok).length;
  const succeeded = total - failed;

  if (!failed) return notify.success(success(succeeded));
  if (!succeeded) return notify.error(failure(failed));
  return notify.warning(partial(succeeded, failed));
};

export { notify };
export default notify;
