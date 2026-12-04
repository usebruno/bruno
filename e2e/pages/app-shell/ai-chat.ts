import { test, Page } from '../../playwright';

export const buildAiChatLocators = (page: Page) => ({
  assistantButton: () => page.getByTestId('ai-assistant'),
  sidebar: () => page.getByTestId('ai-sidebar'),
  promptInput: () => page.getByTestId('ai-sidebar-prompt-input'),
  sendButton: () => page.getByTestId('ai-sidebar-send'),
  assistantMessage: () => page.getByTestId('ai-sidebar-message-assistant')
});

export const openAiChatSidebar = async (page: Page) => {
  await test.step('Open the AI Chat Sidebar', async () => {
    const chat = buildAiChatLocators(page);
    if (!(await chat.sidebar().isVisible())) {
      await chat.assistantButton().click();
    }
    await chat.sidebar().waitFor({ state: 'visible' });
  });
};
