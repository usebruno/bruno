import { createWorker } from './post-to-worker';

describe('createWorker', () => {
  it('returns the worker', () => {
    const worker = {};
    expect(createWorker(() => worker)).toBe(worker);
  });

  it('marks a worker that cannot be created as failed, so the caller does the work itself', () => {
    const create = () => {
      throw new Error('blocked by the content security policy');
    };

    expect(() => createWorker(create)).toThrow(expect.objectContaining({
      workerFailed: true,
      message: 'blocked by the content security policy'
    }));
  });
});
