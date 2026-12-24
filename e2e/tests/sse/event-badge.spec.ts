import { expect, test } from '../../playwright';
import { openRequest, sendRequest, closeAllOpenTabs, buildCommonLocators } from '../../pages';

const COLLECTION_NAME = 'sse-test';
const REQUEST_NAME = 'sse-named-events-request';

test.describe('SSE event badge', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllOpenTabs(page);
  });

  test('shows the event type as a badge only when the event has one', async ({ pageWithUserData: page }) => {
    const { websocket } = buildCommonLocators(page);

    await test.step('Send the request and wait for all events', async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await sendRequest(page, 200);
      await expect(websocket.incomingMessages()).toHaveCount(3);
    });

    await test.step('Verify the badge shows only on events with a type', async () => {
      await expect(websocket.streamMessage.eventBadge('first')).toHaveText('result');
      await expect(websocket.streamMessage.content('first')).toHaveText('first');
      await expect(websocket.streamMessage.eventBadge('second')).toHaveText('error');
      await expect(websocket.streamMessage.content('third')).toHaveText('third');
      await expect(websocket.streamMessage.eventBadge('third')).toHaveCount(0);
    });
  });
});
