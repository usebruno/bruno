const JobPriority = Object.freeze({
  search: 1,
  index: 3,
  mount: 5
});

const DEFAULT_AGING_MS = 1000;

const priorityOf = (task) => task.options?.metadata?.priority ?? JobPriority.mount;

/**
 * workerpool custom `queueStrategy` based on the official priorityQueue example.
 * @see https://github.com/josdejong/workerpool/blob/master/examples/priorityQueue.js
 *
 * Extended with aging (avoids starving lower-priority mount work) and `remove`
 * (queued job cancel / reprioritize for sidebar search).
 */
function PriorityQueue({ now = Date.now, agingMs = DEFAULT_AGING_MS } = {}) {
  this._now = now;
  this._agingMs = agingMs;
  this._entries = [];
  this._sequence = 0;
}

PriorityQueue.prototype.push = function (task) {
  this._entries.push({
    task,
    enqueuedAt: this._now(),
    sequence: this._sequence++
  });
};

PriorityQueue.prototype.pop = function () {
  if (!this._entries.length) return undefined;

  const now = this._now();
  let bestIndex = 0;
  let bestScore = Infinity;

  for (let index = 0; index < this._entries.length; index += 1) {
    const entry = this._entries[index];
    const priority = priorityOf(entry.task);
    const effective = priority - (now - entry.enqueuedAt) / this._agingMs;
    const score = effective * 1e6 + entry.sequence;
    if (score < bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }

  const [entry] = this._entries.splice(bestIndex, 1);
  return entry.task;
};

PriorityQueue.prototype.size = function () {
  return this._entries.length;
};

PriorityQueue.prototype.contains = function (task) {
  return this._entries.some((entry) => entry.task === task);
};

PriorityQueue.prototype.clear = function () {
  this._entries.length = 0;
};

PriorityQueue.prototype.remove = function (predicate) {
  const removed = [];
  const kept = [];
  for (const entry of this._entries) {
    (predicate(entry.task) ? removed : kept).push(entry);
  }
  this._entries = kept;
  return removed.map((entry) => entry.task);
};

module.exports = { PriorityQueue, JobPriority };
