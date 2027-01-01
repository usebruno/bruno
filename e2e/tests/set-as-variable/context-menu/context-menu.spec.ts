import { test, expect } from '../../../playwright';
import { buildCommonLocators, firstRenderedLine, openRequest, selectRequestPaneTab, selectWordAndRightClick, sendRequest } from '../../../pages';

test.describe('Set as variable context menu', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await openRequest(page, 'context-menu', 'json-request');
  });

  test('TC-7694: Verify \'Set as variable\' appears on right-click of selected text in request body', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable } = buildCommonLocators(page);

    await selectRequestPaneTab(page, 'Body');
    const bodyLine = firstRenderedLine(request.bodyEditor());
    await expect(bodyLine).toContainText('bruno');

    await test.step('Select a value in the request body and right-click it', async () => {
      await selectWordAndRightClick(page, bodyLine, 24);
    });

    await test.step('Verify the selection stays highlighted and the menu shows Set as variable', async () => {
      await expect(setAsVariable.selectionHighlight(request.bodyEditor()).first()).toBeVisible();
      await expect(setAsVariable.menuAction()).toHaveText('Set as variable');
    });

    await page.keyboard.press('Escape');
  });

  test('TC-7695: Verify \'Set as variable\' appears for selected text in the URL bar', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request, setAsVariable } = buildCommonLocators(page);

    await test.step('Select part of the URL and right-click it', async () => {
      await selectWordAndRightClick(page, request.urlLine());
    });

    await test.step('Verify the selection stays highlighted and the menu shows Set as variable', async () => {
      await expect(setAsVariable.selectionHighlight(request.urlInput()).first()).toBeVisible();
      await expect(setAsVariable.menuAction()).toHaveText('Set as variable');
    });

    await page.keyboard.press('Escape');
  });

  test('TC-7697: Verify \'Set as variable\' appears for selected text in the response body', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { response, setAsVariable } = buildCommonLocators(page);

    await sendRequest(page, 200);
    await expect(response.codeLine()).toContainText('bruno');

    await test.step('Select a value in the response body and right-click it', async () => {
      await selectWordAndRightClick(page, response.codeLine());
    });

    await test.step('Verify the selection stays highlighted and the menu shows Set as variable', async () => {
      await expect(setAsVariable.selectionHighlight(response.previewContainer()).first()).toBeVisible();
      await expect(setAsVariable.menuAction()).toHaveText('Set as variable');
    });

    await page.keyboard.press('Escape');
  });
});
