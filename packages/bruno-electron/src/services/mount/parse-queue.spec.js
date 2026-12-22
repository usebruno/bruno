const mockRun = jest.fn();
const mockPrioritize = jest.fn();

jest.mock('../pool', () => ({
  getPool: () => ({ run: mockRun, prioritize: mockPrioritize }),
  JobType: { ParseFile: 'parse-file' },
  JobPriority: { search: 1, index: 3, mount: 5 }
}));

const { parseFile, prioritizeSearchHits, clearSearchHits } = require('./parse-queue');

const job = (relativePath) => ({ collectionPath: '/c', relativePath, format: 'bru', type: 'request' });

describe('parse queue', () => {
  let pending;

  beforeEach(() => {
    pending = [];
    mockRun.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
  });

  afterEach(() => {
    clearSearchHits();
    jest.clearAllMocks();
  });

  it('queues parses at mount priority by default', () => {
    parseFile(job('a.bru'));
    expect(mockRun).toHaveBeenCalledWith('parse-file', job('a.bru'), { priority: 5 });
  });

  it('queues a prioritized parse at search priority', () => {
    parseFile(job('a.bru'), { prioritize: true });
    expect(mockRun).toHaveBeenCalledWith('parse-file', job('a.bru'), { priority: 1 });
  });

  it('moves already queued parses for search hits ahead of the rest', () => {
    const hit = parseFile(job('hit.bru'));
    parseFile(job('other.bru'));
    prioritizeSearchHits('/c', ['hit.bru']);
    expect(mockPrioritize).toHaveBeenCalledWith([hit], 1);
  });

  it('queues a later parse of a search hit at search priority until the hits are cleared', () => {
    prioritizeSearchHits('/c', ['late.bru']);
    expect(mockPrioritize).not.toHaveBeenCalled();
    parseFile(job('late.bru'));
    expect(mockRun).toHaveBeenLastCalledWith('parse-file', job('late.bru'), { priority: 1 });

    clearSearchHits();
    parseFile(job('late.bru'));
    expect(mockRun).toHaveBeenLastCalledWith('parse-file', job('late.bru'), { priority: 5 });
  });

  it('stops tracking a parse once it settles', async () => {
    const settled = parseFile(job('done.bru'));
    pending[0]({});
    await settled;
    prioritizeSearchHits('/c', ['done.bru']);
    expect(mockPrioritize).not.toHaveBeenCalled();
  });
});
