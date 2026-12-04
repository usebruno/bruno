import { test, expect } from '../../playwright';
import { openRequest } from '../../pages';
import { buildAiChatLocators, openAiChatSidebar } from '../../pages/app-shell/ai-chat';
import { startMockOpenAiServer } from '../../servers';

const FIRST_REPLY = 'Mock reply for the first prompt.';
const SECOND_REPLY = 'Mock reply for the follow-up prompt.';
const COLLECTION_NAME = 'ai-chat-autofocus';
const REQUEST_NAME = 'request-1';

test.describe('AI chat prompt autofocus', () => {
  test.describe.configure({ timeout: 120_000 });

  let mockServer: Awaited<ReturnType<typeof startMockOpenAiServer>>;

  test.beforeAll(async () => {
    mockServer = await startMockOpenAiServer([FIRST_REPLY, SECOND_REPLY]);
  });

  test.afterAll(() => {
    mockServer.close();
  });

  test('TC-4330: Prompt input auto-focuses after AI response', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const chat = buildAiChatLocators(page);

    await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
    await openAiChatSidebar(page);
    await test.step('Prompt input is available', async () => {
      await expect(chat.promptInput()).toBeVisible();
    });

    await test.step('Enter a valid prompt', async () => {
      await chat.promptInput().fill('Say hello');
    });
    await test.step('Prompt is entered', async () => {
      await expect(chat.promptInput()).toHaveValue('Say hello');
    });

    await test.step('Submit the prompt', async () => {
      await chat.sendButton().click();
    });
    await test.step('Verify that AI response is visible and completed', async () => {
      const reply = chat.assistantMessage().filter({ hasText: FIRST_REPLY });
      await expect(reply).toBeVisible();
      await expect(reply).toHaveAttribute('data-streaming', 'false');
    });

    await test.step('Verify that prompt input regains focus after the response', async () => {
      await expect(chat.promptInput()).toBeFocused();
    });

    await test.step('Type a follow-up without clicking', async () => {
      await page.keyboard.type('Follow up without clicking');
    });
    await test.step('Verify that follow-up text is in the prompt input', async () => {
      await expect(chat.promptInput()).toHaveValue('Follow up without clicking');
    });

    await test.step('Submit the second prompt', async () => {
      await chat.sendButton().click();
    });
    await test.step('Verify that second response completes and prompt regains focus', async () => {
      const reply = chat.assistantMessage().filter({ hasText: SECOND_REPLY });
      await expect(reply).toBeVisible();
      await expect(reply).toHaveAttribute('data-streaming', 'false');
      await expect(chat.promptInput()).toBeFocused();
    });
  });
});
