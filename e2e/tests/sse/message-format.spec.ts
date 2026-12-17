import { expect, test } from '../../playwright';
import {
  openRequest,
  sendRequest,
  closeAllOpenTabs,
  buildCommonLocators,
  expandStreamMessage,
  switchStreamMessageFormat
} from '../../pages';

const COLLECTION_NAME = 'sse-test';
const REQUEST_NAME = 'sse-mixed-formats-request';
const JSON_EVENT = '{"state":"ready","count":2}';
const TEXT_EVENT = 'plain text event';

test.describe('SSE message format', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllOpenTabs(page);
  });

  test('shows each event data as its own message with a format dropdown', async ({ pageWithUserData: page }) => {
    const { websocket } = buildCommonLocators(page);

    await test.step('Receive one message per event, without the data: prefix', async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await sendRequest(page, 200);
      await expect(websocket.incomingMessages()).toHaveCount(2);
      await expect(websocket.streamMessage.row(JSON_EVENT).getByTestId('ws-message-content')).toHaveText(JSON_EVENT);
    });

    await test.step('JSON event defaults to JSON, Raw shows the event data', async () => {
      await expandStreamMessage(page, JSON_EVENT);
      await expect(websocket.streamMessage.formatButton(JSON_EVENT)).toHaveText('JSON');
      await expect(websocket.streamMessage.editor(JSON_EVENT)).toContainText('"state": "ready"');

      await switchStreamMessageFormat(page, JSON_EVENT, 'raw');
      await expect(websocket.streamMessage.editorLines(JSON_EVENT)).toHaveText([JSON_EVENT]);
    });

    await test.step('Plain text event defaults to Raw', async () => {
      await expandStreamMessage(page, TEXT_EVENT);
      await expect(websocket.streamMessage.formatButton(TEXT_EVENT)).toHaveText('Raw');
      await expect(websocket.streamMessage.editorLines(TEXT_EVENT)).toHaveText([TEXT_EVENT]);
    });
  });
});
