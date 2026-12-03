import postmanToBruno from '../../../src/postman/postman-to-bruno';
import brunoToPostman from '../../../src/postman/bruno-to-postman';
import { diffDescriptionNodes } from './compare-descriptions';
import { fixtureFiles, readFixture } from './helpers';

describe('description round-trip (Postman -> Bruno -> Postman)', () => {
  it.each(fixtureFiles)('preserves the descriptions of %s', async (fixture) => {
    const original = readFixture(fixture);
    const { collection } = await postmanToBruno(original);
    const roundTripped = brunoToPostman(collection);

    expect(diffDescriptionNodes(original, roundTripped)).toEqual([]);
  });
});
