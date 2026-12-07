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
 *
 * Aging shifts every waiting entry by the same amount as time passes, so the relative order
 * is fixed at push time: key = priority + enqueuedAt / agingMs. That lets a binary min-heap
 * give O(log n) push/pop instead of rescoring the whole queue on every pop.
 * @see https://github.com/josdejong/workerpool/blob/master/examples/priorityQueue.js
 */
class PriorityQueue {
  #now;
  #agingMs;
  #heap = [];
  #sequence = 0;

  constructor({ now = Date.now, agingMs = DEFAULT_AGING_MS } = {}) {
    this.#now = now;
    this.#agingMs = agingMs;
  }

  #before(a, b) {
    return a.key !== b.key ? a.key < b.key : a.sequence < b.sequence;
  }

  #siftUp(index) {
    const heap = this.#heap;
    const entry = heap[index];
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.#before(entry, heap[parent])) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = entry;
  }

  #siftDown(index) {
    const heap = this.#heap;
    const entry = heap[index];
    const half = heap.length >> 1;
    while (index < half) {
      let child = 2 * index + 1;
      if (child + 1 < heap.length && this.#before(heap[child + 1], heap[child])) child += 1;
      if (!this.#before(heap[child], entry)) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = entry;
  }

  push(task) {
    const enqueuedAt = this.#now();
    this.#heap.push({
      task,
      key: priorityOf(task) + enqueuedAt / this.#agingMs,
      sequence: this.#sequence++
    });
    this.#siftUp(this.#heap.length - 1);
  }

  pop() {
    const heap = this.#heap;
    if (!heap.length) return undefined;

    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      this.#siftDown(0);
    }
    return top.task;
  }

  size() {
    return this.#heap.length;
  }

  contains(task) {
    return this.#heap.some((entry) => entry.task === task);
  }

  clear() {
    this.#heap.length = 0;
  }

  remove(predicate) {
    const removed = [];
    const kept = [];
    for (const entry of this.#heap) {
      (predicate(entry.task) ? removed : kept).push(entry);
    }
    if (!removed.length) return [];
    // Floyd heapify: O(n)
    this.#heap = kept;
    for (let index = (kept.length >> 1) - 1; index >= 0; index -= 1) this.#siftDown(index);
    return removed.map((entry) => entry.task);
  }
}

module.exports = { PriorityQueue, JobPriority };
