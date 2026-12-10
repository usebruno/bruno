/**
 * Load-test settings → the engine's load profile, plus the shape preview and
 * a one-line description of what the run will do.
 *
 * Two ways to set the load:
 * - Virtual users: N users each run the flow in a loop; the server's speed sets the pace.
 * - Requests per second: runs start on a schedule, whatever the response time.
 * The four profiles (Fixed, Ramp up, Spike, Peak) shape either one.
 */

// "Requests per second" runs add senders (virtual users) as needed, up to this many.
export const MAX_SENDERS = 10000;
export const MAX_REQUESTS_PER_SECOND = 100000;

export const LOAD_BY_OPTIONS = [
  { value: 'users', label: 'Virtual users' },
  { value: 'rate', label: 'Requests per second' }
];

export const PROFILE_OPTIONS = [
  { value: 'fixed', label: 'Fixed', hint: 'The same number of users for the whole test.' },
  { value: 'ramp', label: 'Ramp up', hint: 'Starts at an initial load and rises to the maximum, then holds.' },
  { value: 'spike', label: 'Spike', hint: 'A steady base load with a sudden jump to the maximum and back.' },
  { value: 'peak', label: 'Peak', hint: 'Rises gradually to the peak, holds, then comes back down.' }
];

// Where each profile's segments begin and end, as shares of the test duration.
// Users move these by dragging the markers on the preview. Defaults match
// Postman's: ramp up starts at 25% and reaches the maximum at 50%; a spike
// rises from ~42% to its top at 50% and is back down at ~58%; a peak climbs
// from 1/6 to 5/12, holds until 7/12 and is back down at 5/6.
export const DEFAULT_MARKERS = {
  ramp: [0.25, 0.5],
  spike: [50 / 120, 60 / 120, 70 / 120],
  peak: [20 / 120, 50 / 120, 70 / 120, 100 / 120]
};

const toNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export const clampUsers = (value) => Math.max(1, Math.floor(toNumber(value, 1)));
export const clampRate = (value) => Math.min(Math.max(1, Math.round(toNumber(value, 1))), MAX_REQUESTS_PER_SECOND);
const clampBase = (value, max) => Math.min(Math.max(0, Math.floor(toNumber(value, 0))), max);
export const isRateMode = (config) => config.loadBy === 'rate';

// The maximum and the base/initial load in the current unit (users or requests per second).
const loadLevels = (config) => {
  if (isRateMode(config)) {
    const max = clampRate(config.rps);
    return { max, base: clampBase(config.baseRps, max) };
  }
  const max = clampUsers(config.vus);
  return { max, base: clampBase(config.baseVus, max) };
};
export const durationSecOf = (config) => Math.max(1, Math.round(toNumber(config.durationMin, 1) * 60));

// Marker positions in whole seconds, in order, at least one second apart where the duration allows.
export const markersFor = (config, type = config.profileType) => {
  const defaults = DEFAULT_MARKERS[type];
  if (!defaults) return [];
  const durationSec = durationSecOf(config);
  const saved = config.markers?.[type];
  const fractions = Array.isArray(saved) && saved.length === defaults.length ? saved : defaults;
  const seconds = [];
  fractions.forEach((fraction, index) => {
    const previous = index ? seconds[index - 1] : 0;
    const value = Math.round(Math.min(1, Math.max(0, toNumber(fraction, defaults[index]))) * durationSec);
    seconds.push(Math.min(durationSec, Math.max(previous, value)));
  });
  return seconds;
};

const shapeStages = (config) => {
  const { max, base } = loadLevels(config);
  const durationSec = durationSecOf(config);
  const marks = markersFor(config);
  const span = (from, to) => Math.max(0, to - from);

  switch (config.profileType) {
    case 'ramp': {
      const [start, top] = marks;
      return [
        { durationSec: 0, target: base },
        { durationSec: start, target: base },
        { durationSec: span(start, top), target: max },
        { durationSec: span(top, durationSec), target: max }
      ];
    }
    case 'spike': {
      const [start, top, end] = marks;
      return [
        { durationSec: 0, target: base },
        { durationSec: start, target: base },
        { durationSec: span(start, top), target: max },
        { durationSec: span(top, end), target: base },
        { durationSec: span(end, durationSec), target: base }
      ];
    }
    case 'peak': {
      const [start, top, holdEnd, end] = marks;
      return [
        { durationSec: 0, target: base },
        { durationSec: start, target: base },
        { durationSec: span(start, top), target: max },
        { durationSec: span(top, holdEnd), target: max },
        { durationSec: span(holdEnd, end), target: base },
        { durationSec: span(end, durationSec), target: base }
      ];
    }
    default:
      return [
        { durationSec: 0, target: max },
        { durationSec: durationSec, target: max }
      ];
  }
};

export const buildProfile = (config) => {
  if (isRateMode(config)) {
    // Senders are added as needed, up to MAX_SENDERS.
    return { type: 'arrival-rate', stages: shapeStages(config), maxVUs: MAX_SENDERS };
  }
  if (['ramp', 'spike', 'peak'].includes(config.profileType)) return { type: 'ramp', stages: shapeStages(config) };
  return { type: 'fixed', vus: clampUsers(config.vus), durationSec: durationSecOf(config) };
};

// Points [seconds, load] for the preview chart.
export const previewPoints = (config) => {
  const points = [];
  let time = 0;
  shapeStages(config).forEach((stage, index) => {
    if (index > 0) time += stage.durationSec;
    points.push([time, stage.target]);
  });
  return points;
};

const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

const formatDuration = (seconds) => {
  if (seconds < 60) return plural(seconds, 'second');
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? plural(minutes, 'minute') : `${minutes.toFixed(1)} minutes`;
};

// One sentence describing what the run will do.
export const describePlan = (config, { requestCount, setupCount = 0, teardownCount = 0 }) => {
  const { max, base } = loadLevels(config);
  const duration = formatDuration(durationSecOf(config));
  const rateMode = isRateMode(config);
  const flow = requestCount === 1 ? 'the request' : 'all requests sequentially';
  const level = (value) => (rateMode ? `${value.toLocaleString()} requests per second` : plural(value, 'virtual user'));
  const lead = (value) => (rateMode ? level(value) : `${level(value)} run`);
  const tail = rateMode
    ? ` Requests are sent on schedule whatever the response time${requestCount > 1 ? ` (${(max / requestCount).toLocaleString(undefined, { maximumFractionDigits: 1 })} runs of ${plural(requestCount, 'request')} per second at the top)` : ''}; senders are added as needed, up to ${MAX_SENDERS.toLocaleString()}.`
    : `, each executing ${flow}.`;

  let sentence;
  switch (config.profileType) {
    case 'ramp': {
      const [start, top] = markersFor(config);
      const total = durationSecOf(config);
      sentence = `${lead(base)} for ${formatDuration(start)}, ramp up to ${max.toLocaleString()} over ${formatDuration(top - start)}, then maintain ${max.toLocaleString()} for ${formatDuration(total - top)}`;
      break;
    }
    case 'spike': {
      const [start, top, end] = markersFor(config);
      const total = durationSecOf(config);
      sentence = `${lead(base)} for ${formatDuration(start)}, spike to ${max.toLocaleString()} over ${formatDuration(top - start)}, drop to ${base.toLocaleString()} over ${formatDuration(end - top)}, then maintain ${base.toLocaleString()} for ${formatDuration(total - end)}`;
      break;
    }
    case 'peak': {
      const [start, top, holdEnd, end] = markersFor(config);
      const total = durationSecOf(config);
      sentence = `${lead(base)} for ${formatDuration(start)}, ramp up to ${max.toLocaleString()} over ${formatDuration(top - start)}, maintain ${max.toLocaleString()} for ${formatDuration(holdEnd - top)}, decrease to ${base.toLocaleString()} over ${formatDuration(end - holdEnd)}, then maintain ${base.toLocaleString()} for ${formatDuration(total - end)}`;
      break;
    }
    default:
      sentence = `${lead(max)} for ${duration}`;
  }
  sentence = rateMode ? `${sentence}.${tail}` : `${sentence}${tail}`;

  const extras = [];
  if (setupCount) extras.push(config.setupScope === 'user' ? `setup runs once per user first (${plural(setupCount, 'request')})` : `setup runs once before the test (${plural(setupCount, 'request')})`);
  if (teardownCount) extras.push(config.setupScope === 'user' ? `teardown once per user at the end (${plural(teardownCount, 'request')})` : `teardown once after it (${plural(teardownCount, 'request')})`);
  return extras.length ? `${sentence} Also: ${extras.join('; ')}.` : sentence;
};
