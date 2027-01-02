import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  openRequest,
  openTimelineEntryResponse,
  selectResponsePaneTab,
  sendRequest
} from '../../../pages';

const COLLECTION_NAME = 'timeline';

test.describe('Timeline - failed OAuth2 token calls', () => {
  test('shows the token call when the authorization server rejects it', async ({ pageWithUserData: page }) => {
    const { timeline } = buildCommonLocators(page);
    const tokenEntry = timeline.entriesOfKind('oauth');

    await openRequest(page, COLLECTION_NAME, 'oauth2-token-failed');
    // The request is still sent without a token, and /ping does not need one.
    await sendRequest(page, 200);
    await selectResponsePaneTab(page, 'Timeline');

    await test.step('Verify the rejected token call has its own row', async () => {
      await expect(timeline.entries()).toHaveCount(2);
      await expect(tokenEntry).toHaveCount(1);
      await expect(timeline.entryMethod(tokenEntry)).toHaveText('POST');
      await expect(timeline.entryUrl(tokenEntry)).toContainText('/api/auth/oauth2/client_credentials/token');
      await expect(timeline.entryStatus(tokenEntry)).toContainText('401');
    });

    await openTimelineEntryResponse(page, tokenEntry);

    await test.step('Verify the row shows why the token call failed', async () => {
      await expect(timeline.entryDetail(tokenEntry)).toContainText('Invalid client details or scope');
    });
  });
});
