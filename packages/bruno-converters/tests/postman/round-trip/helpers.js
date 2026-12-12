import fs from 'fs';
import path from 'path';
import { DiffKind } from '../../common/diff-kind';

const FIXTURES_DIR = path.join(__dirname, 'fixtures');

export const fixtureFiles = fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.postman_collection.json'));

export const readFixture = (file) => JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));

export const formatDiff = (d, location = `[${d.node}]`) => {
  switch (d.kind) {
    case DiffKind.KEY_MISSING_IN_ROUNDTRIP:
      return `${location} DROPPED on round-trip (original=${JSON.stringify(d.original)})`;
    case DiffKind.KEY_ONLY_IN_ROUNDTRIP:
      return `${location} ADDED on round-trip (roundtrip=${JSON.stringify(d.roundTripped)})`;
    case DiffKind.VALUE_MISMATCH:
      return `${location} CHANGED original=${JSON.stringify(d.original)} roundtrip=${JSON.stringify(d.roundTripped)}`;
    case DiffKind.TYPE_MISMATCH:
      return `${location} TYPE CHANGED original=${JSON.stringify(d.original)} roundtrip=${JSON.stringify(d.roundTripped)}`;
    default:
      return `${location} ${d.kind}`;
  }
};
