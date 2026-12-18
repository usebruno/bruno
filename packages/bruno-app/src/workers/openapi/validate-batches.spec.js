import { validateBatches } from './validate-batches';

const encode = (text) => new TextEncoder().encode(text);
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

// Stands in for validate-worker.js: a batch whose text is `invalid:<index>` fails at that item.
const fakeValidator = (started) => () => {
  const worker = {
    terminate: jest.fn(),
    postMessage: ({ json, start }) => {
      const text = new TextDecoder().decode(json);
      setTimeout(() => {
        if (text === 'crash') {
          worker.onerror({ message: 'worker crashed' });
          return;
        }
        const failure = /^invalid:(\d+)$/.exec(text);
        worker.onmessage({ data: failure ? { invalid: { error: `items[${failure[1]}] is invalid`, index: Number(failure[1]) } } : { json: encode(text) } });
      }, start === 0 ? 20 : 0);
    }
  };
  started.push(worker);
  return worker;
};

describe('validateBatches', () => {
  it('joins the validated batches in collection order and ends its workers', async () => {
    const started = [];
    const batches = [{ start: 0, json: encode('1,2') }, { start: 2, json: encode('3') }, { start: 3, json: encode('4') }];

    const itemsJson = await validateBatches(batches, 2, fakeValidator(started));

    expect(decode(itemsJson)).toEqual([1, 2, 3, 4]);
    expect(started).toHaveLength(2);
    started.forEach((worker) => expect(worker.terminate).toHaveBeenCalled());
  });

  it('reports the first invalid item in collection order, though a later one fails first', async () => {
    const batches = [{ start: 0, json: encode('invalid:0') }, { start: 1, json: encode('invalid:1') }];

    await expect(validateBatches(batches, 2, fakeValidator([]))).rejects.toThrow('The Collection has an invalid schema: items[0] is invalid');
  });

  it('takes no more batches once an item is invalid', async () => {
    const started = [];
    const batches = [{ start: 0, json: encode('1') }, { start: 1, json: encode('invalid:1') }, { start: 2, json: encode('3') }];

    await expect(validateBatches(batches, 1, fakeValidator(started))).rejects.toThrow('items[1] is invalid');
    expect(batches[2]).not.toBeNull();
  });

  it('ends every worker when one fails, though another is still validating', async () => {
    const started = [];
    const batches = [{ start: 0, json: encode('1') }, { start: 1, json: encode('crash') }];

    await expect(validateBatches(batches, 2, fakeValidator(started))).rejects.toMatchObject({ workerFailed: true });
    started.forEach((worker) => expect(worker.terminate).toHaveBeenCalled());
  });
});
