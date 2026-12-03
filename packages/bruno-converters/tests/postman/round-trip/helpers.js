import fs from 'fs';
import path from 'path';

const FIXTURES_DIR = path.join(__dirname, 'fixtures');

export const fixtureFiles = fs.readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.postman_collection.json'));

export const readFixture = (file) => JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
