import { expect, test } from '../../playwright';
import {
  openRequest,
  closeAllOpenTabs,
  buildCommonLocators,
  disconnectWs,
  expandStreamMessage,
  switchStreamMessageFormat,
  toggleStreamMessagePreview
} from '../../pages';

const COLLECTION_NAME = 'collection';
const REQUEST_NAME = 'ws-default-body-request';
const ECHOED_MESSAGE = '{"data":{"foo":"bar"}}';
const SENT_MESSAGE = /^\{\s*"foo"/;

test.describe('websocket message format', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await disconnectWs(page);
    await closeAllOpenTabs(page);
  });

  test('shows a JSON message as JSON by default and as the original text in Raw', async ({ pageWithUserData: page }) => {
    const { websocket, runner } = buildCommonLocators(page);

    await test.step('Send the message and wait for the echo', async () => {
      await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
      await runner().click();
      await expect(websocket.streamMessage.row(ECHOED_MESSAGE)).toBeVisible();
    });

    await test.step('Expanded message defaults to JSON', async () => {
      await expandStreamMessage(page, ECHOED_MESSAGE);
      await expect(websocket.streamMessage.formatButton(ECHOED_MESSAGE)).toHaveText('JSON');
      await expect(websocket.streamMessage.editor(ECHOED_MESSAGE)).toContainText('"foo": "bar"');
    });

    await test.step('Raw shows the message as received', async () => {
      await switchStreamMessageFormat(page, ECHOED_MESSAGE, 'raw');
      await expect(websocket.streamMessage.editorLines(ECHOED_MESSAGE)).toHaveText([ECHOED_MESSAGE]);
    });
  });

  test('keeps the format of each message separate', async ({ pageWithUserData: page }) => {
    const { websocket, runner } = buildCommonLocators(page);

    await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
    await runner().click();
    await expect(websocket.streamMessage.row(ECHOED_MESSAGE)).toBeVisible();

    await expandStreamMessage(page, ECHOED_MESSAGE);
    await expandStreamMessage(page, SENT_MESSAGE);
    await switchStreamMessageFormat(page, ECHOED_MESSAGE, 'hex');

    await expect(websocket.streamMessage.formatButton(ECHOED_MESSAGE)).toHaveText('Hex');
    await expect(websocket.streamMessage.formatButton(SENT_MESSAGE)).toHaveText('JSON');
  });

  test('previews a message without changing the other messages', async ({ pageWithUserData: page }) => {
    const { websocket, runner } = buildCommonLocators(page);

    await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
    await runner().click();
    await expect(websocket.streamMessage.row(ECHOED_MESSAGE)).toBeVisible();

    await expandStreamMessage(page, ECHOED_MESSAGE);
    await expandStreamMessage(page, SENT_MESSAGE);
    await toggleStreamMessagePreview(page, ECHOED_MESSAGE);

    await expect(websocket.streamMessage.jsonPreview(ECHOED_MESSAGE)).toContainText('data');
    await expect(websocket.streamMessage.editor(SENT_MESSAGE)).toBeVisible();
    await expect(websocket.streamMessage.jsonPreview(SENT_MESSAGE)).toHaveCount(0);
  });
});
