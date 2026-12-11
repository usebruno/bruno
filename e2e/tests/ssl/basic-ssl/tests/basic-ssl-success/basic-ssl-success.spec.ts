import { runCollection, setSandboxMode } from '../../../../../pages';
import { COLLECTION_NAME } from '../../fixture';
import { assertVerifiedTlsResults } from '../../helpers/runner';
import { test } from '../../playwright-fixture';

test.describe.serial('server certificate verification enabled', () => {
  test.describe.configure({ timeout: 120_000 });

  test('developer mode', async ({ pageWithUserData: page, tlsFixture }) => {
    const hitsBefore = { ...tlsFixture.hits };

    await setSandboxMode(page, COLLECTION_NAME, 'developer');
    await runCollection(page, COLLECTION_NAME);
    await assertVerifiedTlsResults(page, tlsFixture, hitsBefore);
  });

  test('safe mode', async ({ pageWithUserData: page, tlsFixture }) => {
    const hitsBefore = { ...tlsFixture.hits };

    await setSandboxMode(page, COLLECTION_NAME, 'safe');
    await runCollection(page, COLLECTION_NAME);
    await assertVerifiedTlsResults(page, tlsFixture, hitsBefore);
  });
});
