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
const HEX_TEXT_REQUEST_NAME = 'ws-hex-text-request';
const HEX_TEXT_MESSAGE = 'a1b2c3';
const HEX_TEXT_DUMP = '00000000: 61 31 62 32 63 33';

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

  test('shows the bytes in Hex even when the message text looks like hex', async ({ pageWithUserData: page, installFakeClipboard }) => {
    const { websocket, runner } = buildCommonLocators(page);
    const clipboard = await installFakeClipboard(page);

    await test.step('Send the message and wait for it to appear', async () => {
      await openRequest(page, COLLECTION_NAME, HEX_TEXT_REQUEST_NAME);
      await runner().click();
      await expect(websocket.streamMessage.row(HEX_TEXT_MESSAGE)).toBeVisible();
    });

    await test.step('Hex shows the byte dump', async () => {
      await expandStreamMessage(page, HEX_TEXT_MESSAGE);
      await switchStreamMessageFormat(page, HEX_TEXT_MESSAGE, 'hex');
      await expect(websocket.streamMessage.editor(HEX_TEXT_MESSAGE)).toContainText(HEX_TEXT_DUMP);
    });

    await test.step('Copy copies the byte dump', async () => {
      await websocket.streamMessage.copyButton(HEX_TEXT_MESSAGE).click();
      await expect.poll(() => clipboard.copiedText()).toContain(HEX_TEXT_DUMP);
    });
  });
});
