import { test, expect, Page } from '../../playwright';

export type StreamMessageFormat = 'json' | 'html' | 'xml' | 'raw' | 'hex' | 'base64';

const streamMessageRow = (page: Page, pattern: RegExp | string) =>
  page.getByTestId('ws-message').filter({ has: page.getByTestId('ws-message-content').filter({ hasText: pattern }) }).first();

export const buildWebsocketCommonLocators = (page: Page) => ({
  connectionControls: {
    connect: () => page.getByTestId('ws-connect-button'),
    disconnect: () => page.getByTestId('ws-disconnect-button')
  },
  runButton: () => page.getByTestId('run-button'),
  messages: () => page.locator('.ws-message'),
  incomingMessages: () => page.getByTestId('ws-message').and(page.locator('.ws-incoming')),
  messageText: (index: number) => page.getByTestId('ws-message-content').nth(index),
  /**
   * First message whose content matches `pattern`.
   *
   * Prefer this over `messageText(index)` when asserting on one specific message: an outgoing
   * message is recorded only once its write completes, so a fast peer's reply can be listed
   * above the message it answers and shift every index after it.
   */
  messageMatching: (pattern: RegExp | string) =>
    page.getByTestId('ws-message-content').filter({ hasText: pattern }).first(),
  /**
   * First incoming message whose content matches `pattern | string`
   */
  incomingMessageMatching: (pattern: RegExp | string) =>
    page
      .getByTestId('ws-message')
      .and(page.locator('.ws-incoming'))
      .getByTestId('ws-message-content')
      .filter({ hasText: pattern })
      .first(),
  errorMessage: () => page.getByTestId('ws-message-error'),
  /**
   * A received or sent message in the response pane, found by its row text. Works for SSE
   * events too, which render in the same list.
   */
  streamMessage: {
    row: (pattern: RegExp | string) => streamMessageRow(page, pattern),
    content: (pattern: RegExp | string) => streamMessageRow(page, pattern).getByTestId('ws-message-content'),
    eventBadge: (pattern: RegExp | string) => streamMessageRow(page, pattern).getByTestId('sse-event-badge'),
    formatButton: (pattern: RegExp | string) => streamMessageRow(page, pattern).getByTestId('format-response-tab'),
    copyButton: (pattern: RegExp | string) => streamMessageRow(page, pattern).getByTestId('response-copy-btn'),
    editor: (pattern: RegExp | string) => streamMessageRow(page, pattern).locator('.CodeMirror'),
    editorLines: (pattern: RegExp | string) => streamMessageRow(page, pattern).locator('.CodeMirror-line'),
    jsonPreview: (pattern: RegExp | string) => streamMessageRow(page, pattern).locator('.react-json-view')
  },
  message: {
    container: () => page.getByTestId('ws-messages-container'),
    addButton: () => page.getByTestId('ws-add-message'),
    headers: () => page.getByTestId(/^ws-message-header-/),
    header: (index: number) => page.getByTestId(`ws-message-header-${index}`),
    messageWrapper: (index: number) => page.getByTestId(`ws-message-${index}`),
    body: (index: number) => page.getByTestId(`ws-message-body-${index}`),
    editor: (index: number) => page.getByTestId(`ws-message-body-${index}`).locator('.CodeMirror'),
    editorPlaceholder: (index: number) =>
      page.getByTestId(`ws-message-body-${index}`).locator('.CodeMirror-placeholder'),
    editorCode: (index: number) => page.getByTestId(`ws-message-body-${index}`).locator('.CodeMirror-code'),
    labels: () => page.getByTestId(/^ws-message-label-/),
    label: (index: number) => page.getByTestId(`ws-message-label-${index}`),
    nameInputs: () => page.getByTestId(/^ws-message-name-input-/),
    nameInput: (index: number) => page.getByTestId(`ws-message-name-input-${index}`),
    nameTooltip: () => page.getByTestId('ws-message-name-tooltip'),
    prettifyAll: () => page.getByTestId('ws-prettify-all'),
    sendButton: (index: number) => page.getByTestId(`ws-send-msg-${index}`),
    deleteButton: (index: number) => page.getByTestId(`ws-delete-msg-${index}`),
    bodyModeSelector: (index: number) =>
      page.getByTestId(`ws-message-header-${index}`).getByTestId('ws-body-mode-selector'),
    bodyModeLabel: (index: number) =>
      page.getByTestId(`ws-message-header-${index}`).getByTestId('ws-body-mode-label'),
    bodyModeItem: (mode: 'json' | 'xml' | 'text') => page.getByTestId(`ws-body-mode-item-${mode}`)
  },
  toolbar: {
    latestFirst: () => page.getByRole('button', { name: 'Latest First' }),
    latestLast: () => page.getByRole('button', { name: 'Latest Last' }),
    clearResponse: () => page.getByTestId('response-clear-btn')
  }
});

/**
 * Closes the connection of the open ws request.
 *
 * Tests in a file share one app instance and one request, so a connection left open by an earlier
 * test hides the connect button from the next one — the pane renders connect or disconnect, never
 * both. Messages need no cleanup: connecting resets the list.
 */
export const disconnectWs = async (page: Page) => {
  await test.step('Disconnect the ws connection', async () => {
    const locators = buildWebsocketCommonLocators(page);
    const connect = locators.connectionControls.connect();
    const disconnect = locators.connectionControls.disconnect();

    // Neither button is rendered while the connection is opening or closing. Settle on one before
    // the check below, or a mid-transition pane reads as "not connected" and the disconnect is
    // skipped — the no-op this helper exists to avoid.
    await expect(connect.or(disconnect)).toBeVisible();

    if (await disconnect.isVisible()) {
      await disconnect.click();
      await connect.waitFor();
    }
  });
};

const buildLocators = (page: Page) => ({
  websocket: buildWebsocketCommonLocators(page)
});

/**
 * Rename a websocket message by double-clicking its label and typing a new name.
 * @param page - The page object
 * @param index - The zero-based index of the message in the list
 * @param name - The new message name
 */
export const renameWsMessage = async (page: Page, index: number, name: string) => {
  await test.step(`Rename websocket message ${index} to "${name}"`, async () => {
    const { websocket } = buildLocators(page);
    await websocket.message.label(index).dblclick();
    const nameInput = websocket.message.nameInput(index);
    await expect(nameInput).toBeVisible();
    await nameInput.selectText();
    await page.keyboard.type(name);
    await nameInput.press('Enter');
  });
};

export const expandStreamMessage = async (page: Page, pattern: RegExp | string) => {
  await test.step(`Expand stream message matching ${pattern}`, async () => {
    const { websocket } = buildLocators(page);
    await websocket.streamMessage.content(pattern).click();
    await websocket.streamMessage.editor(pattern).waitFor({ state: 'visible' });
  });
};

export const switchStreamMessageFormat = async (page: Page, pattern: RegExp | string, format: StreamMessageFormat) => {
  await test.step(`Show stream message matching ${pattern} as ${format}`, async () => {
    const { websocket } = buildLocators(page);
    await websocket.streamMessage.formatButton(pattern).click();
    await page.getByTestId(`format-response-tab-${format}`).click();
  });
};

export const toggleStreamMessagePreview = async (page: Page, pattern: RegExp | string) => {
  await test.step(`Toggle preview of stream message matching ${pattern}`, async () => {
    const { websocket } = buildLocators(page);
    await websocket.streamMessage.formatButton(pattern).click();
    await page.getByTestId('format-response-tab-dropdown').getByTestId('preview-response-tab').click();
  });
};
