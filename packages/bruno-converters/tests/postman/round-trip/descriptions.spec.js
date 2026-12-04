import postmanToBruno from '../../../src/postman/postman-to-bruno';
import brunoToPostman from '../../../src/postman/bruno-to-postman';
import { diffDescriptionNodes } from './compare-descriptions';
import { fixtureFiles, readFixture } from './helpers';
import { DiffKind } from '../../common/diff-kind';

const formatDiff = (d) => {
  switch (d.kind) {
    case DiffKind.KEY_MISSING_IN_ROUNDTRIP:
      return `[${d.node}] DROPPED on round-trip (original=${JSON.stringify(d.original)})`;
    case DiffKind.KEY_ONLY_IN_ROUNDTRIP:
      return `[${d.node}] ADDED on round-trip (roundtrip=${JSON.stringify(d.roundTripped)})`;
    default:
      return `[${d.node}] CHANGED original=${JSON.stringify(d.original)} roundtrip=${JSON.stringify(d.roundTripped)}`;
  }
};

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

  it('reports a description lost from the first of two repeated query keys', () => {
    const withTags = (firstTagDescription) => ({
      item: [{
        name: 'GET',
        request: {
          url: {
            query: [
              { key: 'tag', value: 'admin', description: firstTagDescription },
              { key: 'tag', value: 'beta', description: 'Second tag' }
            ]
          }
        }
      }]
    });

    expect(diffDescriptionNodes(withTags('First tag'), withTags(''))).toEqual([
      { node: 'request "GET" > query "tag" #1', kind: DiffKind.KEY_MISSING_IN_ROUNDTRIP, original: 'First tag' }
    ]);
  });
});
