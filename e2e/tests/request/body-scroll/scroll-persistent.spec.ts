import path from 'path';
import { test, expect, Page, Locator, waitForReadyPage, closeElectronApp } from '../../../playwright';
import {
  buildCommonLocators,
  buildFileModeLocators,
  buildRequestLocators,
  buildRequestTabsLocators,
  closeAllOpenTabs,
  closeRequestTabDiscardingChanges,
  createCollection,
  createRequest,
  openCollection,
  openEnvironmentConfigTab,
  openEnvironmentInSettings,
  openRequest,
  selectCollectionPaneTab,
  selectCollectionScriptPaneTab,
  selectFolderScriptPaneTab,
  selectfolderPaneTab,
  selectRequestPaneTab,
  selectResponsePaneTab,
  selectScriptSubTab,
  sendRequest,
  setCodeMirrorValue,
  switchToFileMode
} from '../../../pages';

const COLLECTION = 'scroll-fixtures';
const FOLDER = 'test-folder';
const WINDOW_SETTLE_MS = 10_000;

type Open = (page: Page, createTmpDir: (tag?: string) => Promise<string>) => Promise<void>;

const buildScrollLocators = (page: Page) => {
  const { codeMirror, paneTabs, docs, response, timeline } = buildCommonLocators(page);
  const editorScroller = (editor: Locator) => editor.locator('.CodeMirror-scroll');
  return {
    requestEditor: () => editorScroller(codeMirror.within(page.getByTestId('request-pane'))),
    responseEditor: () => editorScroller(codeMirror.within(page.getByTestId('response-pane'))),
    editorByTestId: (testId: string) => editorScroller(codeMirror.byTestId(testId)),
    folderEditor: () => editorScroller(codeMirror.within(paneTabs.folderSettingsContent())),
    collectionEditor: () => editorScroller(codeMirror.within(paneTabs.collectionSettingsContent())),
    fileModeEditor: () => editorScroller(buildFileModeLocators(page).editor()),
    timelineEntryEditor: () => editorScroller(codeMirror.within(page.getByTestId('timeline-detail'))),
    requestPane: () => page.getByTestId('flex-boundary').first(),
    folderPane: () => paneTabs.folderSettingsContent().first(),
    collectionPane: () => paneTabs.collectionSettingsContent().first(),
    responseTab: () => response.tabContent(),
    timeline: () => timeline.container().locator('..'),
    docs: () => docs.richTextContent(),
    tableRows: (tableId: string) => page.getByTestId(tableId).locator('table > tbody > tr[data-index]')
  };
};

const getScrollTop = (scroller: Locator) => scroller.evaluate((element) => element.scrollTop);

const scrollTo = (scroller: Locator, top: number) =>
  scroller.evaluate((element, target) => new Promise<number>((resolve) => {
    element.addEventListener('scroll', () => resolve(element.scrollTop), { once: true });
    element.scrollTop = target;
  }), top);

const getFirstRowIndex = async (rows: Locator) => Number(await rows.first().getAttribute('data-index'));

const scrollTableTo = async (scroller: Locator, rows: Locator, fraction: number) => {
  await expect(async () => {
    await scroller.evaluate((element, position) => { element.scrollTop = element.scrollHeight * position; }, fraction);
    expect(await getFirstRowIndex(rows)).toBeGreaterThan(20);
  }).toPass({ timeout: WINDOW_SETTLE_MS });
  return getFirstRowIndex(rows);
};

const tolerance = (expected: number) => Math.max(50, expected * 0.1);

const expectScrollNear = (actual: number, expected: number) => {
  expect(Math.abs(actual - expected)).toBeLessThan(tolerance(expected));
};

const expectScrollRestored = async (scroller: Locator, expected: number) => {
  expectScrollNear(await getScrollTop(scroller), expected);
};

const expectScrollEventuallyRestored = async (scroller: Locator, expected: number) => {
  await expect.poll(async () => Math.abs((await getScrollTop(scroller)) - expected), { timeout: WINDOW_SETTLE_MS })
    .toBeLessThan(tolerance(expected));
};

const expectRowRestored = async (rows: Locator, expected: number) => {
  await expect.poll(async () => Math.abs((await getFirstRowIndex(rows)) - expected), { timeout: WINDOW_SETTLE_MS })
    .toBeLessThan(5);
};

const openRequestTab = (request: string, tab: string) => async (page: Page) => {
  await openCollection(page, COLLECTION);
  await openRequest(page, COLLECTION, request);
  await selectRequestPaneTab(page, tab);
};

const openFolderTab = (tab: string) => async (page: Page) => {
  await openCollection(page, COLLECTION);
  await buildCommonLocators(page).sidebar.folder(FOLDER).click();
  await selectfolderPaneTab(page, tab);
};

const openCollectionTab = (tab: string) => async (page: Page) => {
  const { sidebar, actions, dropdown } = buildCommonLocators(page);
  await openCollection(page, COLLECTION);
  await sidebar.collection(COLLECTION).hover();
  await actions.collectionActions(COLLECTION).click();
  await dropdown.item('Settings').click();
  await selectCollectionPaneTab(page, tab);
};

const openDocsInMarkdown = (openDocs: (page: Page) => Promise<void>) => async (page: Page) => {
  const { docs } = buildCommonLocators(page);
  await openDocs(page);
  await docs.collectionDocsEditToggle().click();
  await docs.modeSwitchMarkdown().click();
};

const openFolderScript = (subTab: 'pre-request' | 'post-response') => async (page: Page) => {
  await openFolderTab('script')(page);
  await selectFolderScriptPaneTab(page, subTab);
};

const sendTimelineEcho = async (page: Page) => {
  await openCollection(page, COLLECTION);
  await openRequest(page, COLLECTION, 'timeline-echo');
  await sendRequest(page, 200);
};

type ScrollArea = {
  name: string;
  open: Open;
  scroller: (page: Page) => Locator;
  distance: number;
  away: string;
  switchAway: (page: Page) => Promise<void>;
  switchBack: (page: Page) => Promise<void>;
  restoresAfterRender?: boolean;
};

const testScrollIsKept = (area: ScrollArea) => {
  test(`should keep the ${area.name} scroll after switching to ${area.away} and back`, async ({ restartApp, createTmpDir }) => {
    const page = await waitForReadyPage(await restartApp());
    const scroller = area.scroller(page);
    let saved: number;

    await test.step(`Open the ${area.name} and verify it starts at the top`, async () => {
      await area.open(page, createTmpDir);
      await expect(scroller).toBeVisible();
      expect(await getScrollTop(scroller)).toBe(0);
    });

    await test.step(`Scroll the ${area.name} down by ${area.distance}px`, async () => {
      saved = await scrollTo(scroller, area.distance);
      expectScrollNear(saved, area.distance);
    });

    await test.step(`Switch to ${area.away} and back`, async () => {
      await area.switchAway(page);
      await area.switchBack(page);
    });

    await test.step(`Verify the ${area.name} scroll is restored`, async () => {
      if (area.restoresAfterRender) {
        await expectScrollEventuallyRestored(scroller, saved);
      } else {
        await expectScrollRestored(scroller, saved);
      }
    });
  });
};

type TableArea = {
  name: string;
  open: Open;
  scroller: (page: Page) => Locator;
  tableId: string;
  away: string;
  switchAway: (page: Page) => Promise<void>;
  switchBack: (page: Page) => Promise<void>;
};

const testTableScrollIsKept = (area: TableArea) => {
  test(`should keep the ${area.name} table scroll after switching to ${area.away} and back`, async ({ restartApp, createTmpDir }) => {
    const page = await waitForReadyPage(await restartApp());
    const scroller = area.scroller(page);
    const rows = buildScrollLocators(page).tableRows(area.tableId);
    let savedRow: number;

    await test.step(`Open the ${area.name} table and verify it starts at the first row`, async () => {
      await area.open(page, createTmpDir);
      await expect(rows.first()).toBeVisible();
      expect(await getScrollTop(scroller)).toBe(0);
      expect(await getFirstRowIndex(rows)).toBe(0);
    });

    await test.step(`Scroll the ${area.name} table to the middle`, async () => {
      savedRow = await scrollTableTo(scroller, rows, 0.5);
    });

    await test.step(`Switch to ${area.away} and back`, async () => {
      await area.switchAway(page);
      await area.switchBack(page);
    });

    await test.step(`Verify the ${area.name} table shows the same rows again`, async () => {
      await expectRowRestored(rows, savedRow);
    });
  });
};

const toRequestTab = (tab: string) => (page: Page) => selectRequestPaneTab(page, tab);
const toResponseTab = (tab: string) => (page: Page) => selectResponsePaneTab(page, tab);
const toFolderTab = (tab: string) => (page: Page) => selectfolderPaneTab(page, tab);
const toCollectionTab = (tab: string) => (page: Page) => selectCollectionPaneTab(page, tab);

const assertVarsTableRendersAfterScroll = async (
  page: Page,
  { tableId, scroller, namePrefix, lastVarIndex }: { tableId: string; scroller: Locator; namePrefix: string; lastVarIndex: number }
) => {
  const lastRow = page.getByTestId(tableId).locator(`table > tbody > tr[data-row-name="${namePrefix}_var_${lastVarIndex}"]`);

  await expect(async () => {
    await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect(lastRow).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: WINDOW_SETTLE_MS });

  await expect(lastRow).toHaveAttribute('data-index', String(lastVarIndex - 1));
  await expect(lastRow.getByTestId('column-value')).toContainText(`${namePrefix}-${lastVarIndex}`);
  await expect(lastRow).toBeInViewport();
};

test.describe('Scroll Position Persistence', () => {
  test.describe('Request Pane', () => {
    for (const { request, name, away } of [
      { request: 'body-json', name: 'JSON body editor', away: 'Headers' },
      { request: 'body-xml', name: 'XML body editor', away: 'Params' },
      { request: 'body-text', name: 'text body editor', away: 'Headers' },
      { request: 'body-sparql', name: 'SPARQL body editor', away: 'Headers' }
    ]) {
      testScrollIsKept({
        name,
        open: openRequestTab(request, 'Body'),
        scroller: (page) => buildScrollLocators(page).requestEditor(),
        distance: 1500,
        away,
        switchAway: toRequestTab(away),
        switchBack: toRequestTab('Body')
      });
    }

    testScrollIsKept({
      name: 'request tests editor',
      open: openRequestTab('tests', 'Tests'),
      scroller: (page) => buildScrollLocators(page).editorByTestId('test-script-editor'),
      distance: 1500,
      away: 'Vars',
      switchAway: toRequestTab('Vars'),
      switchBack: toRequestTab('Tests')
    });

    testScrollIsKept({
      name: 'req-a body editor',
      open: openRequestTab('req-a', 'Body'),
      scroller: (page) => buildScrollLocators(page).requestEditor(),
      distance: 1500,
      away: 'another request (req-b)',
      switchAway: (page) => openRequest(page, COLLECTION, 'req-b'),
      switchBack: async (page) => {
        await openRequest(page, COLLECTION, 'req-a');
        await selectRequestPaneTab(page, 'Body');
      }
    });

    testScrollIsKept({
      name: 'file body list',
      open: async (page) => {
        await openRequestTab('body-file', 'Body')(page);
        await expect(buildRequestLocators(page).fileBodyTable()).toBeVisible();
      },
      scroller: (page) => buildScrollLocators(page).requestPane(),
      distance: 300,
      away: 'Headers',
      switchAway: toRequestTab('Headers'),
      switchBack: async (page) => {
        await selectRequestPaneTab(page, 'Body');
        await expect(buildRequestLocators(page).fileBodyTable()).toBeVisible();
      },
      restoresAfterRender: true
    });

    testScrollIsKept({
      name: 'request docs with code blocks',
      open: async (page) => {
        await openRequestTab('docs-code-blocks', 'Docs')(page);
        await expect(buildCommonLocators(page).docs.codeBlockPre()).toHaveCount(30);
      },
      scroller: (page) => buildScrollLocators(page).docs(),
      distance: 4000,
      away: 'Headers',
      switchAway: toRequestTab('Headers'),
      switchBack: async (page) => {
        await selectRequestPaneTab(page, 'Docs');
        await expect(buildCommonLocators(page).docs.codeBlockPre()).toHaveCount(30);
      },
      restoresAfterRender: true
    });

    testScrollIsKept({
      name: 'file mode editor',
      open: async (page) => {
        await openCollection(page, COLLECTION);
        await openRequest(page, COLLECTION, 'req-a');
        await switchToFileMode(page);
      },
      scroller: (page) => buildScrollLocators(page).fileModeEditor(),
      distance: 1500,
      away: 'another request (req-b)',
      switchAway: async (page) => {
        await openRequest(page, COLLECTION, 'req-b');
        await expect(buildRequestTabsLocators(page).activeRequestTabLabel()).toContainText('req-b');
      },
      switchBack: async (page) => {
        await openRequest(page, COLLECTION, 'req-a');
        await expect(buildRequestTabsLocators(page).activeRequestTabLabel()).toContainText('req-a');
        await expect(buildFileModeLocators(page).editor()).toBeVisible();
      }
    });

    for (const { request, tab, tableId, name, away } of [
      { request: 'headers-many', tab: 'Headers', tableId: 'request-headers-table', name: 'request headers', away: 'Body' },
      { request: 'assertions-many', tab: 'Assert', tableId: 'assertions-table', name: 'assertions', away: 'Body' },
      { request: 'params-many', tab: 'Params', tableId: 'query-params-table', name: 'query params', away: 'Headers' },
      { request: 'vars-many', tab: 'Vars', tableId: 'request-vars-req', name: 'request vars', away: 'Headers' },
      { request: 'body-form-urlencoded', tab: 'Body', tableId: 'form-urlencoded-table', name: 'form-urlencoded body', away: 'Headers' },
      { request: 'body-multipart', tab: 'Body', tableId: 'multipart-form-table', name: 'multipart form body', away: 'Headers' }
    ]) {
      testTableScrollIsKept({
        name,
        open: openRequestTab(request, tab),
        scroller: (page) => buildScrollLocators(page).requestPane(),
        tableId,
        away,
        switchAway: toRequestTab(away),
        switchBack: toRequestTab(tab)
      });
    }

    test('should keep the pre-request and post-response script scroll separately across tab and sub-tab switches', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());
      const scroll = buildScrollLocators(page);
      const preRequest = scroll.editorByTestId('pre-request-script-editor');
      const postResponse = scroll.editorByTestId('post-response-script-editor');
      let preRequestSaved: number;
      let postResponseSaved: number;

      await test.step('Open the pre-request script and verify it starts at the top', async () => {
        await openRequestTab('script', 'Script')(page);
        await selectScriptSubTab(page, 'pre-request');
        expect(await getScrollTop(preRequest)).toBe(0);
      });

      await test.step('Scroll the pre-request script down', async () => {
        preRequestSaved = await scrollTo(preRequest, 1500);
        expectScrollNear(preRequestSaved, 1500);
      });

      await test.step('Switch to Headers, then through post-response back to pre-request, and verify its scroll', async () => {
        await selectRequestPaneTab(page, 'Headers');
        await selectScriptSubTab(page, 'post-response');
        await selectScriptSubTab(page, 'pre-request');
        await expectScrollEventuallyRestored(preRequest, preRequestSaved);
      });

      await test.step('Open the post-response script and verify it starts at the top', async () => {
        await selectScriptSubTab(page, 'post-response');
        expect(await getScrollTop(postResponse)).toBe(0);
      });

      await test.step('Scroll the post-response script down', async () => {
        postResponseSaved = await scrollTo(postResponse, 1500);
        expectScrollNear(postResponseSaved, 1500);
      });

      await test.step('Switch to Headers and back to the post-response script, and verify its scroll', async () => {
        await selectRequestPaneTab(page, 'Headers');
        await selectRequestPaneTab(page, 'Script');
        await selectScriptSubTab(page, 'post-response');
        await expectScrollEventuallyRestored(postResponse, postResponseSaved);
      });

      await test.step('Switch between the two sub-tabs and verify each keeps its own scroll', async () => {
        await selectScriptSubTab(page, 'pre-request');
        await expectScrollEventuallyRestored(preRequest, preRequestSaved);
        await selectScriptSubTab(page, 'post-response');
        await expectScrollEventuallyRestored(postResponse, postResponseSaved);
      });
    });

    test('should keep the docs Markdown mode after switching to Headers and back', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());
      const { docs } = buildCommonLocators(page);

      await test.step('Open the request docs in edit mode and switch to Markdown', async () => {
        await openRequestTab('docs-code-blocks', 'Docs')(page);
        await docs.editToggle().click();
        await docs.modeSwitchMarkdown().click();
        await expect(docs.requestDocsMarkdownEditor()).toBeVisible();
      });

      await test.step('Switch to Headers and back to Docs', async () => {
        await selectRequestPaneTab(page, 'Headers');
        await selectRequestPaneTab(page, 'Docs');
      });

      await test.step('Verify the Markdown editor is still shown', async () => {
        await expect(docs.requestDocsMarkdownEditor()).toBeVisible();
        await expect(docs.richTextContent()).toBeHidden();
      });
    });
  });

  test.describe('Response Pane', () => {
    testScrollIsKept({
      name: 'response body',
      open: sendTimelineEcho,
      scroller: (page) => buildScrollLocators(page).responseEditor(),
      distance: 1500,
      away: 'response Headers',
      switchAway: toResponseTab('Headers'),
      switchBack: toResponseTab('Response')
    });

    testScrollIsKept({
      name: 'response headers',
      open: async (page, createTmpDir) => {
        await createCollection(page, 'scroll-response-headers', await createTmpDir('scroll-response-headers'));
        await createRequest(page, 'req-resp-headers', 'scroll-response-headers', { url: 'https://jsonplaceholder.typicode.com/todos' });
        await sendRequest(page, 200);
        await selectResponsePaneTab(page, 'Headers');
      },
      scroller: (page) => buildScrollLocators(page).responseTab(),
      distance: 200,
      away: 'Response',
      switchAway: toResponseTab('Response'),
      switchBack: toResponseTab('Headers')
    });

    testScrollIsKept({
      name: 'response timeline',
      open: async (page, createTmpDir) => {
        const sendButton = buildRequestLocators(page).sendButton();
        await createCollection(page, 'scroll-response-timeline', await createTmpDir('scroll-response-timeline'));
        await createRequest(page, 'req-timeline', 'scroll-response-timeline', { url: 'http://localhost:8081/ping' });
        for (let attempt = 0; attempt < 25; attempt++) {
          await sendButton.click();
          await sendButton.click();
        }
        await selectResponsePaneTab(page, 'Timeline');
      },
      scroller: (page) => buildScrollLocators(page).timeline(),
      distance: 500,
      away: 'Response',
      switchAway: toResponseTab('Response'),
      switchBack: toResponseTab('Timeline')
    });

    testScrollIsKept({
      name: 'timeline entry body',
      open: async (page) => {
        const { timeline } = buildCommonLocators(page);
        await sendTimelineEcho(page);
        await selectResponsePaneTab(page, 'Timeline');
        await timeline.itemHeader(timeline.items().first()).click();
      },
      scroller: (page) => buildScrollLocators(page).timelineEntryEditor(),
      distance: 600,
      away: 'Response',
      switchAway: toResponseTab('Response'),
      switchBack: toResponseTab('Timeline'),
      restoresAfterRender: true
    });
  });

  test.describe('Folder Settings', () => {
    testScrollIsKept({
      name: 'folder tests editor',
      open: openFolderTab('test'),
      scroller: (page) => buildScrollLocators(page).editorByTestId('folder-tests-editor'),
      distance: 1500,
      away: 'folder headers',
      switchAway: toFolderTab('headers'),
      switchBack: toFolderTab('test')
    });

    testScrollIsKept({
      name: 'folder docs Markdown editor',
      open: openDocsInMarkdown(openFolderTab('docs')),
      scroller: (page) => buildScrollLocators(page).folderEditor(),
      distance: 1500,
      away: 'folder headers',
      switchAway: toFolderTab('headers'),
      switchBack: async (page) => {
        await selectfolderPaneTab(page, 'docs');
        await buildCommonLocators(page).docs.modeSwitchMarkdown().click();
      }
    });

    for (const subTab of ['pre-request', 'post-response'] as const) {
      testScrollIsKept({
        name: `folder ${subTab} script`,
        open: openFolderScript(subTab),
        scroller: (page) => buildScrollLocators(page).editorByTestId(`folder-${subTab}-script-editor`),
        distance: 1500,
        away: 'folder headers',
        switchAway: toFolderTab('headers'),
        switchBack: async (page) => {
          await selectfolderPaneTab(page, 'script');
          await selectFolderScriptPaneTab(page, subTab);
        },
        restoresAfterRender: true
      });
    }

    testScrollIsKept({
      name: 'folder pre-request script',
      open: openFolderScript('pre-request'),
      scroller: (page) => buildScrollLocators(page).editorByTestId('folder-pre-request-script-editor'),
      distance: 400,
      away: 'the post-response sub-tab',
      switchAway: (page) => selectFolderScriptPaneTab(page, 'post-response'),
      switchBack: (page) => selectFolderScriptPaneTab(page, 'pre-request'),
      restoresAfterRender: true
    });

    for (const { tab, tableId } of [
      { tab: 'headers', tableId: 'folder-headers' },
      { tab: 'vars', tableId: 'folder-vars-req' }
    ]) {
      testTableScrollIsKept({
        name: `folder ${tab}`,
        open: openFolderTab(tab),
        scroller: (page) => buildScrollLocators(page).folderPane(),
        tableId,
        away: 'folder script',
        switchAway: toFolderTab('script'),
        switchBack: toFolderTab(tab)
      });
    }

    test('should keep the folder docs rich text scroll after switching to headers and back', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());
      const { docs, codeMirror, paneTabs } = buildCommonLocators(page);
      const richText = buildScrollLocators(page).docs();
      const longContent = Array.from({ length: 80 }, (_, index) => `## Heading ${index + 1}\n\nSome paragraph content for line ${index + 1}.`).join('\n\n');
      let saved: number;

      await test.step('Open the folder docs in edit mode', async () => {
        await openFolderTab('docs')(page);
        await docs.folderDocsEditToggle().click();
        await expect(richText).toBeVisible();
      });

      await test.step('Replace the docs with long Markdown and return to rich text', async () => {
        await docs.modeSwitchMarkdown().click();
        await setCodeMirrorValue(codeMirror.within(paneTabs.folderSettingsContent()), longContent);
        await docs.modeSwitchDocs().click();
        await expect.poll(() => richText.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(600);
      });

      await test.step('Scroll the rich text editor down from the top', async () => {
        await richText.evaluate((element) => { element.scrollTop = 0; });
        saved = await scrollTo(richText, 600);
        expectScrollNear(saved, 600);
      });

      await test.step('Switch to headers and back to docs', async () => {
        await selectfolderPaneTab(page, 'headers');
        await selectfolderPaneTab(page, 'docs');
      });

      await test.step('Verify the rich text scroll is restored', async () => {
        await expectScrollRestored(richText, saved);
      });
    });
  });

  test.describe('Collection Settings', () => {
    testScrollIsKept({
      name: 'collection tests editor',
      open: openCollectionTab('tests'),
      scroller: (page) => buildScrollLocators(page).collectionEditor(),
      distance: 1500,
      away: 'collection headers',
      switchAway: toCollectionTab('headers'),
      switchBack: toCollectionTab('tests')
    });

    testScrollIsKept({
      name: 'collection docs Markdown editor',
      open: openDocsInMarkdown(openCollectionTab('overview')),
      scroller: (page) => buildScrollLocators(page).collectionEditor(),
      distance: 1500,
      away: 'collection headers',
      switchAway: toCollectionTab('headers'),
      switchBack: async (page) => {
        await selectCollectionPaneTab(page, 'overview');
        await buildCommonLocators(page).docs.modeSwitchMarkdown().click();
      }
    });

    for (const { tab, tableId } of [
      { tab: 'headers', tableId: 'collection-headers' },
      { tab: 'vars', tableId: 'collection-vars-req' }
    ]) {
      testTableScrollIsKept({
        name: `collection ${tab}`,
        open: openCollectionTab(tab),
        scroller: (page) => buildScrollLocators(page).collectionPane(),
        tableId,
        away: 'collection script',
        switchAway: toCollectionTab('script'),
        switchBack: toCollectionTab(tab)
      });
    }

    test('should keep the collection pre-request and post-response script scroll separately', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());
      const scroll = buildScrollLocators(page);
      const preRequest = scroll.editorByTestId('collection-pre-request-script-editor');
      const postResponse = scroll.editorByTestId('collection-post-response-script-editor');
      const returnToScript = async (subTab: 'pre-request' | 'post-response') => {
        await selectCollectionPaneTab(page, 'headers');
        await selectCollectionPaneTab(page, 'script');
        await selectCollectionScriptPaneTab(page, subTab);
      };
      let preRequestSaved: number;
      let postResponseSaved: number;

      await test.step('Open the collection pre-request script and verify it starts at the top', async () => {
        await openCollectionTab('script')(page);
        await selectCollectionScriptPaneTab(page, 'pre-request');
        expect(await getScrollTop(preRequest)).toBe(0);
      });

      await test.step('Scroll the pre-request script, switch to headers and back, and verify its scroll', async () => {
        preRequestSaved = await scrollTo(preRequest, 1500);
        expectScrollNear(preRequestSaved, 1500);
        await returnToScript('pre-request');
        await expectScrollRestored(preRequest, preRequestSaved);
      });

      await test.step('Open the post-response script and verify it starts at the top', async () => {
        await selectCollectionScriptPaneTab(page, 'post-response');
        expect(await getScrollTop(postResponse)).toBe(0);
      });

      await test.step('Scroll the post-response script, switch to headers and back, and verify its scroll', async () => {
        postResponseSaved = await scrollTo(postResponse, 1500);
        expectScrollNear(postResponseSaved, 1500);
        await returnToScript('post-response');
        await expectScrollRestored(postResponse, postResponseSaved);
      });

      await test.step('Switch between the two sub-tabs and verify each keeps its own scroll', async () => {
        await selectCollectionScriptPaneTab(page, 'pre-request');
        await expectScrollEventuallyRestored(preRequest, preRequestSaved);
        await selectCollectionScriptPaneTab(page, 'post-response');
        await expectScrollEventuallyRestored(postResponse, postResponseSaved);
      });
    });
  });

  test.describe('Vars tables', () => {
    for (const { level, open, tableId, namePrefix, scroller } of [
      { level: 'request', open: openRequestTab('vars-many', 'Vars'), tableId: 'request-vars-req', namePrefix: 'req', scroller: 'requestPane' as const },
      { level: 'folder', open: openFolderTab('vars'), tableId: 'folder-vars-req', namePrefix: 'fold', scroller: 'folderPane' as const },
      { level: 'collection', open: openCollectionTab('vars'), tableId: 'collection-vars-req', namePrefix: 'coll', scroller: 'collectionPane' as const }
    ]) {
      test(`should render the last ${level} variable with its value after scrolling to the bottom`, async ({ restartApp }) => {
        const page = await waitForReadyPage(await restartApp());

        await test.step(`Open the ${level} vars table`, async () => {
          await open(page);
        });

        await test.step('Scroll to the bottom and verify the last row shows its name and value', async () => {
          await assertVarsTableRendersAfterScroll(page, {
            tableId,
            scroller: buildScrollLocators(page)[scroller](),
            namePrefix,
            lastVarIndex: 100
          });
        });
      });
    }
  });

  test.describe('Environments', () => {
    for (const { scope, firstEnvironment, secondEnvironment } of [
      { scope: 'collection' as const, firstEnvironment: 'env-01', secondEnvironment: 'env-02' },
      { scope: 'global' as const, firstEnvironment: 'global-env-01', secondEnvironment: 'global-env-02' }
    ]) {
      const openEnvironmentSettings = async (page: Page) => {
        await openCollection(page, COLLECTION);
        await openEnvironmentConfigTab(page, scope);
      };

      test(`should keep the scroll of each ${scope} environment separately when switching between them`, async ({ restartApp }) => {
        const page = await waitForReadyPage(await restartApp());
        const { environment } = buildCommonLocators(page);
        const scroller = environment.variablesScroller();
        const rows = environment.varRows();
        const switchToEnvironment = async (name: string) => {
          await openEnvironmentInSettings(page, name, scope);
          await expect(rows.first()).toBeVisible();
        };
        const expectAtTop = async () => {
          await expect.poll(() => getScrollTop(scroller)).toBe(0);
          expect(await getFirstRowIndex(rows)).toBe(0);
        };
        let firstSavedRow: number;
        let secondSavedRow: number;

        await test.step(`Open ${firstEnvironment} and verify it starts at the top`, async () => {
          await openEnvironmentSettings(page);
          await switchToEnvironment(firstEnvironment);
          await expectAtTop();
        });

        await test.step(`Scroll ${firstEnvironment} to the middle`, async () => {
          firstSavedRow = await scrollTableTo(scroller, rows, 0.5);
        });

        await test.step(`Open ${secondEnvironment}, verify it starts at the top and scroll it further down`, async () => {
          await switchToEnvironment(secondEnvironment);
          await expectAtTop();
          secondSavedRow = await scrollTableTo(scroller, rows, 0.75);
          expect(Math.abs(secondSavedRow - firstSavedRow)).toBeGreaterThan(10);
        });

        await test.step(`Switch back to ${firstEnvironment} and verify its scroll is restored`, async () => {
          await switchToEnvironment(firstEnvironment);
          await expectRowRestored(rows, firstSavedRow);
        });

        await test.step(`Switch back to ${secondEnvironment} and verify its scroll is restored`, async () => {
          await switchToEnvironment(secondEnvironment);
          await expectRowRestored(rows, secondSavedRow);
        });
      });

      test(`should keep the ${scope} environment Variables and Secrets scroll separately`, async ({ restartApp }) => {
        const page = await waitForReadyPage(await restartApp());
        const { environment } = buildCommonLocators(page);
        const scroller = environment.variablesScroller();
        const rows = environment.varRows();
        let variablesRow: number;
        let secretsRow: number;

        await test.step(`Open the Variables tab of ${firstEnvironment} and scroll it to the middle`, async () => {
          await openEnvironmentSettings(page);
          await openEnvironmentInSettings(page, firstEnvironment, scope);
          await expect(rows.first()).toBeVisible();
          variablesRow = await scrollTableTo(scroller, rows, 0.5);
        });

        await test.step('Open Secrets, verify it starts at the top and scroll it further down', async () => {
          await environment.secretsTab().click();
          await expect.poll(() => getScrollTop(scroller)).toBe(0);
          secretsRow = await scrollTableTo(scroller, rows, 0.75);
          expect(Math.abs(secretsRow - variablesRow)).toBeGreaterThan(10);
        });

        await test.step('Go back to Variables and verify its own scroll is restored', async () => {
          await environment.variablesTab().click();
          await expectRowRestored(rows, variablesRow);
        });

        await test.step('Go back to Secrets and verify its own scroll is restored', async () => {
          await environment.secretsTab().click();
          await expectRowRestored(rows, secretsRow);
        });
      });
    }
  });

  test.describe('Clearing', () => {
    const scrollBodyAndVerifyKept = async (page: Page) => {
      const editor = buildScrollLocators(page).requestEditor();
      await openRequestTab('body-json', 'Body')(page);
      const saved = await scrollTo(editor, 1500);
      expectScrollNear(saved, 1500);
      await selectRequestPaneTab(page, 'Headers');
      await selectRequestPaneTab(page, 'Body');
      await expectScrollRestored(editor, saved);
    };

    const reopenBodyAndVerifyAtTop = async (page: Page) => {
      const editor = buildScrollLocators(page).requestEditor();
      await openRequest(page, COLLECTION, 'body-json');
      await expect(buildRequestTabsLocators(page).activeRequestTabLabel()).toContainText('body-json');
      await selectRequestPaneTab(page, 'Body');
      await expect(editor).toBeVisible();
      expect(await getScrollTop(editor)).toBe(0);
    };

    test('should reset the scroll of a request once its tab is closed', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());
      const tabs = buildRequestTabsLocators(page);

      await test.step('Scroll the body and verify it is kept while the tab is open', async () => {
        await scrollBodyAndVerifyKept(page);
      });

      await test.step('Close the tab', async () => {
        await tabs.requestTab('body-json').hover();
        await tabs.closeTab('body-json').click();
        await expect(tabs.requestTab('body-json')).toHaveCount(0);
      });

      await test.step('Reopen the request and verify the body starts at the top', async () => {
        await reopenBodyAndVerifyAtTop(page);
      });
    });

    test('should reset the scroll of every request once all tabs are closed', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());

      await test.step('Scroll the body and verify it is kept while the tab is open', async () => {
        await scrollBodyAndVerifyKept(page);
      });

      await test.step('Close all tabs with the keyboard shortcut', async () => {
        await closeAllOpenTabs(page);
      });

      await test.step('Reopen the request and verify the body starts at the top', async () => {
        await reopenBodyAndVerifyAtTop(page);
      });
    });

    const editBodyToCreateUnsavedChanges = async (page: Page) => {
      await buildScrollLocators(page).requestEditor().click();
      await page.keyboard.type(' ');
      await expect(buildRequestTabsLocators(page).requestTabDraftIndicator('body-json')).toBeVisible();
    };

    test('should reset the scroll of a request closed with its unsaved changes discarded', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());

      await test.step('Scroll the body and verify it is kept while the tab is open', async () => {
        await scrollBodyAndVerifyKept(page);
      });

      await test.step('Edit the body so the request has unsaved changes', async () => {
        await editBodyToCreateUnsavedChanges(page);
      });

      await test.step('Close the tab and discard the changes', async () => {
        await closeRequestTabDiscardingChanges(page, 'body-json');
      });

      await test.step('Reopen the request and verify the body starts at the top', async () => {
        await reopenBodyAndVerifyAtTop(page);
      });
    });

    test('should reset the scroll of every request after closing all tabs and discarding unsaved changes', async ({ restartApp }) => {
      const page = await waitForReadyPage(await restartApp());

      await test.step('Scroll the body and verify it is kept while the tab is open', async () => {
        await scrollBodyAndVerifyKept(page);
      });

      await test.step('Edit the body so the request has unsaved changes', async () => {
        await editBodyToCreateUnsavedChanges(page);
      });

      await test.step('Close all tabs and discard the changes', async () => {
        await closeAllOpenTabs(page);
      });

      await test.step('Reopen the request and verify the body starts at the top', async () => {
        await reopenBodyAndVerifyAtTop(page);
      });
    });

    test('should reset the scroll after the app restarts', async ({ launchElectronApp, createTmpDir }) => {
      const userDataPath = await createTmpDir('scroll-restart');
      const firstApp = await launchElectronApp({ initUserDataPath: path.join(__dirname, 'init-user-data'), userDataPath });

      await test.step('Scroll the body and verify it is kept within the session', async () => {
        await scrollBodyAndVerifyKept(await waitForReadyPage(firstApp));
      });

      await test.step('Restart the app with the same user data', async () => {
        await closeElectronApp(firstApp);
      });

      const page = await waitForReadyPage(await launchElectronApp({ userDataPath }));

      await test.step('Reopen the request and verify the body starts at the top', async () => {
        await openCollection(page, COLLECTION);
        await reopenBodyAndVerifyAtTop(page);
      });
    });
  });
});
