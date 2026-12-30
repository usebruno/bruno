import postmanToBruno from '../../../src/postman/postman-to-bruno';
import brunoToPostman from '../../../src/postman/bruno-to-postman';
import { diffDescriptionNodes } from './compare-descriptions';
import { fixtureFiles, formatDiff, readFixture } from './helpers';
import { DiffKind } from '../../common/diff-kind';

describe('description round-trip (Postman -> Bruno -> Postman)', () => {
  it.each(fixtureFiles)('preserves the descriptions of %s', async (fixture) => {
    const original = readFixture(fixture);
    const { collection } = await postmanToBruno(original);
    const roundTripped = brunoToPostman(collection);

    const diffs = diffDescriptionNodes(original, roundTripped);

    if (diffs.length) {
      console.log(`\n[${fixture}] ${diffs.length} description diff(s):`);
      diffs.forEach((d) => console.log('  ' + formatDiff(d)));
    }

    expect(diffs).toEqual([]);
  });
});

describe('diffDescriptionNodes', () => {
  it('reports a description lost from the first of two repeated query keys', () => {
    const original = {
      item: [{
        name: 'GET',
        request: {
          url: {
            query: [
              { key: 'tag', value: 'admin', description: 'First tag' },
              { key: 'tag', value: 'beta', description: 'Second tag' }
            ]
          }
        }
      }]
    };
    const roundTripped = {
      item: [{
        name: 'GET',
        request: {
          url: {
            query: [
              { key: 'tag', value: 'admin', description: '' },
              { key: 'tag', value: 'beta', description: 'Second tag' }
            ]
          }
        }
      }]
    };

    expect(diffDescriptionNodes(original, roundTripped)).toEqual([
      { node: 'request "GET" > query "tag" #1', kind: DiffKind.KEY_MISSING_IN_ROUNDTRIP, original: 'First tag' }
    ]);
  });

  it('treats non-string description content as equal to its string form', () => {
    const original = {
      item: [{
        name: 'GET',
        request: {
          url: {
            query: [
              { key: 'page', value: '1', description: { content: 5 } },
              { key: 'filter', value: '', description: { content: { a: 1 } } }
            ]
          }
        }
      }]
    };
    const roundTripped = {
      item: [{
        name: 'GET',
        request: {
          url: {
            query: [
              { key: 'page', value: '1', description: '5' },
              { key: 'filter', value: '', description: '{"a":1}' }
            ]
          }
        }
      }]
    };

    expect(diffDescriptionNodes(original, roundTripped)).toEqual([]);
  });
});
