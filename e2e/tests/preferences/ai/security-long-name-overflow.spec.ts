import { test, expect } from '../../../playwright';
import {
  addCustomRedactedHeader,
  buildCommonLocators,
  getCustomHeaderChipTextOverflow,
  openAiPreferences
} from '../../../pages';

const LONG_NAME_TOKEN
  = `X-Very-Long-Custom-${'a'.repeat(160)}-token`;

const narrowViewport = { width: 900, height: 800 };

test.describe('AI Security custom redaction', () => {
  test(
    'TC-4331: long name token stays inside the Security pane without overflowing',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { ai } = buildCommonLocators(page);

      await openAiPreferences(page, 'security');

      await test.step('Verify security pane shows custom redacted headers', async () => {
        await expect(ai.security.pane()).toBeVisible();
        await expect(ai.security.customHeadersSection()).toBeVisible();
      });

      await test.step('Add a long name token as a custom redacted header', async () => {
        await addCustomRedactedHeader(page, LONG_NAME_TOKEN);
      });

      await test.step('Verify long name token stays within the custom headers section', async () => {
        const input = ai.security.customHeader(LONG_NAME_TOKEN);
        await expect(input).toBeVisible();
        await expect(input).toContainText(LONG_NAME_TOKEN);

        const inputBox = await input.boundingBox();
        const sectionBox = await ai.security.customHeadersSection().boundingBox();

        expect(inputBox).not.toBeNull();
        expect(sectionBox).not.toBeNull();
        expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(sectionBox!.x + sectionBox!.width + 1);

        const textOverflow = await getCustomHeaderChipTextOverflow(page, LONG_NAME_TOKEN);
        expect(textOverflow.overflows).toBe(false);
      });

      await test.step('Long name token still stays within the section after narrowing the window', async () => {
        await page.setViewportSize(narrowViewport);

        const input = ai.security.customHeader(LONG_NAME_TOKEN);
        await expect(input).toBeVisible();

        const inputBox = await input.boundingBox();
        const sectionBox = await ai.security.customHeadersSection().boundingBox();

        expect(inputBox).not.toBeNull();
        expect(sectionBox).not.toBeNull();
        expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(sectionBox!.x + sectionBox!.width + 1);

        const textOverflow = await getCustomHeaderChipTextOverflow(page, LONG_NAME_TOKEN);
        expect(textOverflow.overflows).toBe(false);
      });
    }
  );
});
