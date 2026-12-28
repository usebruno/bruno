import path from 'path';
import fs from 'fs';
import { test, expect, closeElectronApp, type ElectronApplication, type Page } from '../../playwright';
import { buildCommonLocators, openWorkspaceFromDialog } from '../../pages';
import { buildTitleBarLocators } from '../../pages/app-shell/title-bar';
import {
  buildSidebarRowMenuLocators,
  closeMenuByClickingOutside,
  expandSidebarSections,
  getScrollTop,
  openMenuByRightClick,
  openMenuFromButton,
  selectCollections,
  scrollWithMouseWheel,
  type SidebarListName
} from '../../pages/sidebar/row-menu';
import { initBruCollection, waitForReadyPage, writeBruRequest } from '../../utils';

const WORKSPACE_NAME = 'RowMenuScrollWorkspace';
const ROW_COUNT = 30;
const SCROLL_AMOUNT = 120;
const GIT_COLLECTION = 'git-collection';
const REQUEST = 'list-pets';
const EXAMPLE = 'pets-found';
const SIDEBAR_LISTS: SidebarListName[] = ['collections', 'apiSpecs', 'mockServers'];

const SECTION_TITLES: Record<SidebarListName, string> = {
  collections: 'Collections',
  apiSpecs: 'API Specs',
  mockServers: 'Mock Servers'
};

const rowName = (prefix: string, index: number) => `${prefix}-${String(index).padStart(2, '0')}`;

const mockServerYml = (name: string, port: number, responseName: string) => `mockserver: 2.0.0
info:
  name: ${name}
  type: mock
config:
  port: ${port}
routes:
  - info:
      name: ${responseName}
      type: http
    http:
      request:
        method: GET
        url: /pets
      response:
        status: 200
        body:
          type: json
          data: '[]'
`;

const seedWorkspace = (workspacePath: string) => {
  const collections = [
    `  - name: ${GIT_COLLECTION}\n    path: collections/${GIT_COLLECTION}\n    remote: https://github.com/usebruno/does-not-exist.git`
  ];
  const specs: string[] = [];
  fs.mkdirSync(path.join(workspacePath, 'specs'));
  fs.mkdirSync(path.join(workspacePath, 'mocks'));

  for (let index = 1; index <= ROW_COUNT; index++) {
    const collection = rowName('collection', index);
    const collectionPath = path.join(workspacePath, 'collections', collection);
    fs.mkdirSync(collectionPath, { recursive: true });
    initBruCollection(collectionPath, collection);
    if (index === 1) writeBruRequest(collectionPath, REQUEST, { seq: 1, examples: [EXAMPLE] });
    collections.push(`  - name: ${collection}\n    path: collections/${collection}`);

    const spec = rowName('spec', index);
    fs.writeFileSync(
      path.join(workspacePath, 'specs', `${spec}.yaml`),
      `openapi: 3.0.0\ninfo:\n  title: ${spec}\n  version: 1.0.0\npaths: {}\n`
    );
    specs.push(`  - name: ${spec}\n    path: specs/${spec}.yaml`);

    const mock = rowName('mock', index);
    fs.writeFileSync(
      path.join(workspacePath, 'mocks', `${mock}.yml`),
      mockServerYml(mock, 4800 + index, rowName('response', index))
    );
  }

  fs.writeFileSync(
    path.join(workspacePath, 'workspace.yml'),
    [
      'opencollection: 1.0.0',
      'info:',
      `  name: ${WORKSPACE_NAME}`,
      '  type: workspace',
      'collections:',
      ...collections,
      'specs:',
      ...specs,
      'docs: \'\'',
      ''
    ].join('\n')
  );
};

const ROW_TO_TEST: Record<SidebarListName, string> = {
  collections: rowName('collection', 2),
  apiSpecs: rowName('spec', 2),
  mockServers: rowName('mock', 2)
};

test.describe('Sidebar row menu scroll lock', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeEach(async ({ launchElectronApp, createTmpDir }) => {
    const workspacePath = await createTmpDir('row-menu-scroll-workspace');
    seedWorkspace(workspacePath);

    app = await launchElectronApp();
    page = await waitForReadyPage(app);
    await openWorkspaceFromDialog(app, page, workspacePath);
    await expect(buildTitleBarLocators(page).activeWorkspaceName()).toHaveText(WORKSPACE_NAME);
    await expandSidebarSections(page, [SECTION_TITLES.apiSpecs, SECTION_TITLES.mockServers]);

    const { row } = buildSidebarRowMenuLocators(page);
    for (const list of SIDEBAR_LISTS) {
      await expect(row[list](ROW_TO_TEST[list])).toBeVisible();
    }
  });

  test.afterEach(async () => {
    await closeElectronApp(app);
  });

  for (const list of SIDEBAR_LISTS) {
    test(`${SECTION_TITLES[list]} row menu: sidebar does not scroll until the menu closes`, async () => {
      const locators = buildSidebarRowMenuLocators(page);
      const button = locators.rowActions[list](ROW_TO_TEST[list]);

      await openMenuFromButton(page, locators.row[list](ROW_TO_TEST[list]), button);
      const menuPositionBefore = await locators.menu().boundingBox();

      await test.step('No section scrolls and the menu does not move', async () => {
        for (const sidebarList of SIDEBAR_LISTS) {
          await scrollWithMouseWheel(page, locators.list(sidebarList), SCROLL_AMOUNT);
          expect(await getScrollTop(locators.list(sidebarList))).toBe(0);
        }
        expect(await locators.menu().boundingBox()).toEqual(menuPositionBefore);
        await expect(button).toBeVisible();
      });

      await closeMenuByClickingOutside(page);

      await test.step('Every section scrolls again', async () => {
        for (const sidebarList of SIDEBAR_LISTS) {
          await scrollWithMouseWheel(page, locators.list(sidebarList), SCROLL_AMOUNT);
          await expect.poll(() => getScrollTop(locators.list(sidebarList))).toBeGreaterThan(0);
        }
      });
    });
  }

  test('right-click menu: sidebar does not scroll until the menu closes', async () => {
    const { row, list } = buildSidebarRowMenuLocators(page);

    await openMenuByRightClick(page, row.collections(ROW_TO_TEST.collections));
    await scrollWithMouseWheel(page, list('collections'), SCROLL_AMOUNT);
    expect(await getScrollTop(list('collections'))).toBe(0);

    await closeMenuByClickingOutside(page);
    await scrollWithMouseWheel(page, list('collections'), SCROLL_AMOUNT);
    await expect.poll(() => getScrollTop(list('collections'))).toBeGreaterThan(0);
  });

  test('multi-select right-click menu: sidebar does not scroll until the menu closes', async () => {
    const { row, list } = buildSidebarRowMenuLocators(page);
    const firstCollection = rowName('collection', 2);
    const secondCollection = rowName('collection', 3);

    await selectCollections(page, [firstCollection, secondCollection]);
    await expect(row.collections(firstCollection)).toHaveAttribute('data-selected', 'true');
    await expect(row.collections(secondCollection)).toHaveAttribute('data-selected', 'true');

    await openMenuByRightClick(page, row.collections(secondCollection));
    await scrollWithMouseWheel(page, list('collections'), SCROLL_AMOUNT);
    expect(await getScrollTop(list('collections'))).toBe(0);

    await closeMenuByClickingOutside(page);
    await scrollWithMouseWheel(page, list('collections'), SCROLL_AMOUNT);
    await expect.poll(() => getScrollTop(list('collections'))).toBeGreaterThan(0);
  });

  test('Git collection, request, example and add request menus: sidebar does not scroll', async () => {
    const locators = buildSidebarRowMenuLocators(page);
    const { sidebar } = buildCommonLocators(page);
    const list = locators.list('collections');
    const collectionWithRequest = rowName('collection', 1);
    const emptyCollection = rowName('collection', 2);

    await test.step('Show a request, its example and an empty collection', async () => {
      await sidebar.collectionChevron(collectionWithRequest).click();
      await sidebar.requestExamplesToggle(REQUEST).click();
      await sidebar.collectionChevron(emptyCollection).click();
      await expect(sidebar.example(EXAMPLE)).toBeVisible();
      await expect(sidebar.emptyStateCta(emptyCollection)).toBeVisible();
    });

    const menus = [
      { name: 'git collection', row: sidebar.gitRemoteRow(GIT_COLLECTION), button: locators.gitRemoteActions(GIT_COLLECTION) },
      { name: 'request', row: sidebar.itemRow(REQUEST), button: sidebar.rowMenu(REQUEST).trigger() },
      { name: 'example', row: sidebar.example(EXAMPLE), button: locators.exampleActions(EXAMPLE) },
      { name: 'add request', row: sidebar.emptyStateCta(emptyCollection), button: sidebar.emptyStateCta(emptyCollection) }
    ];

    for (const { name, row, button } of menus) {
      await test.step(`The ${name} menu`, async () => {
        await openMenuFromButton(page, row, button);
        await scrollWithMouseWheel(page, list, SCROLL_AMOUNT);
        expect(await getScrollTop(list)).toBe(0);
        await closeMenuByClickingOutside(page);
      });
    }

    await scrollWithMouseWheel(page, list, SCROLL_AMOUNT);
    await expect.poll(() => getScrollTop(list)).toBeGreaterThan(0);
  });

  test('opening a mock server menu does not move the list', async () => {
    const locators = buildSidebarRowMenuLocators(page);
    const mockServerFurtherDown = rowName('mock', 6);
    const row = locators.row.mockServers(mockServerFurtherDown);
    const rowPositionBefore = await row.boundingBox();

    await openMenuFromButton(page, row, locators.rowActions.mockServers(mockServerFurtherDown));

    await expect(locators.menuItem('Delete')).toBeInViewport({ ratio: 1 });
    expect(await row.boundingBox()).toEqual(rowPositionBefore);
  });

  test('row menus open towards the outside of the sidebar', async () => {
    const locators = buildSidebarRowMenuLocators(page);
    const responseName = rowName('response', 2);
    await locators.mockResponsesToggle(ROW_TO_TEST.mockServers).click();

    const menus = [
      ...SIDEBAR_LISTS.map((list) => ({
        name: SECTION_TITLES[list],
        row: locators.row[list](ROW_TO_TEST[list]),
        button: locators.rowActions[list](ROW_TO_TEST[list])
      })),
      {
        name: 'mock response',
        row: locators.mockResponseRow(responseName),
        button: locators.mockResponseActions(responseName)
      }
    ];

    for (const { name, row, button } of menus) {
      await test.step(`The ${name} menu`, async () => {
        await openMenuFromButton(page, row, button);
        const buttonBox = await button.boundingBox();
        const menuBox = await locators.menu().boundingBox();
        expect(menuBox!.x).toBeGreaterThanOrEqual(buttonBox!.x);
        await closeMenuByClickingOutside(page);
      });
    }
  });

  test('mock response menu: sidebar does not scroll until the menu closes', async () => {
    const locators = buildSidebarRowMenuLocators(page);
    const mockList = locators.list('mockServers');
    const responseName = rowName('response', 2);

    await locators.mockResponsesToggle(ROW_TO_TEST.mockServers).click();
    await openMenuFromButton(
      page,
      locators.mockResponseRow(responseName),
      locators.mockResponseActions(responseName)
    );
    await scrollWithMouseWheel(page, mockList, SCROLL_AMOUNT);
    expect(await getScrollTop(mockList)).toBe(0);

    await closeMenuByClickingOutside(page);
    await scrollWithMouseWheel(page, mockList, SCROLL_AMOUNT);
    await expect.poll(() => getScrollTop(mockList)).toBeGreaterThan(0);
  });
});
