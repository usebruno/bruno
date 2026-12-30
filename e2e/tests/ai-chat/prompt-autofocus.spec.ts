import { test, expect } from '../../playwright';
import { openRequest, buildCommonLocators, openAiChatSidebar } from '../../pages';
import { startMockOpenAiServer } from '../../servers';

const FIRST_REPLY = 'Mock reply for the first prompt.';
const SECOND_REPLY = 'Mock reply for the follow-up prompt.';
const COLLECTION_NAME = 'ai-chat-autofocus';
const REQUEST_NAME = 'request-1';

test.describe('AI chat prompt autofocus', () => {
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
    const { aiChat } = buildCommonLocators(page);

    await openRequest(page, COLLECTION_NAME, REQUEST_NAME);
    await openAiChatSidebar(page);
    await test.step('Verify prompt input section is visible', async () => {
      await expect(aiChat.promptInput()).toBeVisible();
    });

    await test.step('Enter a valid prompt', async () => {
      await aiChat.promptInput().fill('Say hello');
    });
    await test.step('Verify entered prompt is visible', async () => {
      await expect(aiChat.promptInput()).toHaveValue('Say hello');
    });

    await test.step('Submit the prompt', async () => {
      await aiChat.sendButton().click();
    });
    await test.step('Verify that AI response is visible and completed', async () => {
      const reply = aiChat.assistantMessage().filter({ hasText: FIRST_REPLY });
      await expect(reply).toBeVisible();
      await expect(reply).toHaveAttribute('data-streaming', 'false');
    });

    await test.step('Verify that prompt input regains focus after the response', async () => {
      await expect(aiChat.promptInput()).toBeFocused();
    });

    await test.step('Type a follow-up without clicking', async () => {
      await page.keyboard.type('Follow up without clicking');
    });
    await test.step('Verify that follow-up text is in the prompt input', async () => {
      await expect(aiChat.promptInput()).toHaveValue('Follow up without clicking');
    });

    await test.step('Submit the second prompt', async () => {
      await aiChat.sendButton().click();
    });
    await test.step('Verify that second response completes and prompt regains focus', async () => {
      const reply = aiChat.assistantMessage().filter({ hasText: SECOND_REPLY });
      await expect(reply).toBeVisible();
      await expect(reply).toHaveAttribute('data-streaming', 'false');
      await expect(aiChat.promptInput()).toBeFocused();
    });
  });
});
