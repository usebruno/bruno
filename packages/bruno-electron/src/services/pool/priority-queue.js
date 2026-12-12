const JobPriority = Object.freeze({
  search: 1,
  index: 3,
  mount: 5
});

const DEFAULT_AGING_MS = 1000;

const priorityOf = (task) => task.options?.metadata?.priority ?? JobPriority.mount;

/**
 * workerpool custom queueStrategy — lower metadata.priority runs first, with aging so
 * mount work is not starved; `remove` supports search cancel / reprioritize.
 * @see https://github.com/josdejong/workerpool/blob/master/examples/priorityQueue.js
 */
class PriorityQueue {
  #now;
  #agingMs;
  #entries = [];
  #sequence = 0;

  constructor({ now = Date.now, agingMs = DEFAULT_AGING_MS } = {}) {
    this.#now = now;
    this.#agingMs = agingMs;
  }

  push(task) {
    this.#entries.push({
      task,
      enqueuedAt: this.#now(),
      sequence: this.#sequence++
    });
  }

  pop() {
    if (!this.#entries.length) return undefined;

    const now = this.#now();
    let bestIndex = 0;
    let bestScore = Infinity;

    for (let index = 0; index < this.#entries.length; index += 1) {
      const entry = this.#entries[index];
      const priority = priorityOf(entry.task);
      const effective = priority - (now - entry.enqueuedAt) / this.#agingMs;
      const score = effective * 1e6 + entry.sequence;
      if (score < bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }

    const [entry] = this.#entries.splice(bestIndex, 1);
    return entry.task;
  }

  size() {
    return this.#entries.length;
  }

  contains(task) {
    return this.#entries.some((entry) => entry.task === task);
  }

  clear() {
    this.#entries.length = 0;
  }

  remove(predicate) {
    const removed = [];
    const kept = [];
    for (const entry of this.#entries) {
      (predicate(entry.task) ? removed : kept).push(entry);
    }
    this.#entries = kept;
    return removed.map((entry) => entry.task);
  }
}

module.exports = { PriorityQueue, JobPriority };
