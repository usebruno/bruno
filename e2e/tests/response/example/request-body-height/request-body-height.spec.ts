import { test, expect, Locator, Page } from '../../../../playwright';
import { buildResponseExampleLocators, openExampleFromSidebar, openRequest } from '../../../../pages';
import { setResponsePaneOrientation } from '../../../../pages/app-shell/title-bar';

const COLLECTION_NAME = 'response-example-body-height';
const BODY_ONLY = { request: 'create-order', example: 'Order Example' };
const WITH_PARAMS_AND_HEADERS = { request: 'order-with-params-headers', example: 'Order Example With Params And Headers' };
const HORIZONTAL_EDITOR_MIN_HEIGHT = 384;
const VERTICAL_EDITOR_MIN_HEIGHT = 150;

type Orientation = 'horizontal' | 'vertical';

const getBox = async (locator: Locator) => {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
};

const expectEditorToFillPane = async (editor: Locator, pane: Locator) => {
  const editorBox = await getBox(editor);
  const paneBox = await getBox(pane);
  expect(Math.abs(editorBox.y + editorBox.height - (paneBox.y + paneBox.height))).toBeLessThanOrEqual(1);
};

const expectEditorMinHeight = async (editor: Locator, minHeight: number) => {
  expect((await getBox(editor)).height).toBeGreaterThanOrEqual(minHeight);
};

const expectStackedTopToBottom = async (sections: Locator[]) => {
  for (let index = 1; index < sections.length; index++) {
    const aboveBox = await getBox(sections[index - 1]);
    const belowBox = await getBox(sections[index]);
    expect(belowBox.y).toBeGreaterThanOrEqual(aboveBox.y + aboveBox.height);
  }
};

const expectToScroll = async (scroller: Locator) => {
  await expect.poll(() => scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
};

const openExample = async (page: Page, { request, example }: { request: string; example: string }, orientation: Orientation) => {
  await setResponsePaneOrientation(page, orientation);
  await openRequest(page, COLLECTION_NAME, request);
  await test.step(`Open the "${example}" example`, async () => {
    await openExampleFromSidebar(page, request, example);
    await expect(buildResponseExampleLocators(page).editButton()).toBeVisible();
  });
};

test.describe('Response example editors', () => {
  test.describe('in the horizontal layout', () => {
    test('fill the request and response panes when the body is the only request section', async ({ pageWithUserData: page }) => {
      const responseExample = buildResponseExampleLocators(page);
      await openExample(page, BODY_ONLY, 'horizontal');

      await test.step('Verify the request body editor fills the request pane below the URL bar', async () => {
        await expectStackedTopToBottom([responseExample.requestUrlBar(), responseExample.requestBody()]);
        await expectEditorMinHeight(responseExample.requestBody(), HORIZONTAL_EDITOR_MIN_HEIGHT);
        await expectEditorToFillPane(responseExample.requestBody(), responseExample.requestPane());
      });

      await test.step('Verify the response editor fills the response pane', async () => {
        await expectEditorToFillPane(responseExample.responseContent(), responseExample.responsePane());
      });
    });

    test('keep the request body editor at its minimum height below the params and headers tables', async ({ pageWithUserData: page }) => {
      const responseExample = buildResponseExampleLocators(page);
      await openExample(page, WITH_PARAMS_AND_HEADERS, 'horizontal');

      await test.step('Verify the URL bar, params table, headers table and request body editor are stacked in order', async () => {
        await expectStackedTopToBottom([
          responseExample.requestUrlBar(),
          responseExample.requestQueryParamsTable(),
          responseExample.requestHeadersTable(),
          responseExample.requestBody()
        ]);
      });

      await test.step('Verify the request body editor keeps its minimum height and the request pane scrolls', async () => {
        await expectEditorMinHeight(responseExample.requestBody(), HORIZONTAL_EDITOR_MIN_HEIGHT);
        await expectToScroll(responseExample.requestPaneScroller());
      });

      await test.step('Verify the response editor fills the response pane', async () => {
        await expectEditorToFillPane(responseExample.responseContent(), responseExample.responsePane());
      });
    });
  });

  test.describe('in the vertical layout', () => {
    test('keep the request body editor at its minimum height and fill the response pane', async ({ pageWithUserData: page }) => {
      const responseExample = buildResponseExampleLocators(page);
      await openExample(page, BODY_ONLY, 'vertical');

      await test.step('Verify the request body editor sits below the URL bar, keeps its minimum height and the request pane scrolls', async () => {
        await expectStackedTopToBottom([responseExample.requestUrlBar(), responseExample.requestBody()]);
        await expectEditorMinHeight(responseExample.requestBody(), VERTICAL_EDITOR_MIN_HEIGHT);
        await expectToScroll(responseExample.requestPaneScroller());
      });

      await test.step('Verify the response editor fills the response pane', async () => {
        await expectEditorToFillPane(responseExample.responseContent(), responseExample.responsePane());
      });
    });

    test('keep the request body editor at its minimum height below the params and headers tables', async ({ pageWithUserData: page }) => {
      const responseExample = buildResponseExampleLocators(page);
      await openExample(page, WITH_PARAMS_AND_HEADERS, 'vertical');

      await test.step('Verify the URL bar, params table, headers table and request body editor are stacked in order', async () => {
        await expectStackedTopToBottom([
          responseExample.requestUrlBar(),
          responseExample.requestQueryParamsTable(),
          responseExample.requestHeadersTable(),
          responseExample.requestBody()
        ]);
      });

      await test.step('Verify the request body editor keeps its minimum height and the request pane scrolls', async () => {
        await expectEditorMinHeight(responseExample.requestBody(), VERTICAL_EDITOR_MIN_HEIGHT);
        await expectToScroll(responseExample.requestPaneScroller());
      });

      await test.step('Verify the response editor fills the response pane', async () => {
        await expectEditorToFillPane(responseExample.responseContent(), responseExample.responsePane());
      });
    });
  });
});
