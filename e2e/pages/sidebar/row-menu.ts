import { test, Locator, Page } from '../../playwright';
import { waitForPredicate } from '../../utils/wait';
import { buildApiSpecPanelLocators } from '../api-spec';
import { SELECT_MODIFIER } from '../environment/environment';
import { buildSidebarLocators } from './collection-tree';

export type SidebarListName = 'collections' | 'apiSpecs' | 'mockServers';

const LIST_TEST_IDS: Record<SidebarListName, string> = {
  collections: 'sidebar-collections-scroller',
  apiSpecs: 'api-specs-list',
  mockServers: 'mock-servers-list'
};

export const buildSidebarRowMenuLocators = (page: Page) => {
  const sidebar = buildSidebarLocators(page);
  const apiSpecs = buildApiSpecPanelLocators(page);
  const mockServerRow = (name: string) => page.getByTestId(/^mock-server-sidebar-item-/).filter({ hasText: name });
  const mockResponseRow = (name: string) => page.getByTestId(/^mock-response-sidebar-item-/).filter({ hasText: name });

  return {
    sectionTitle: (title: string) => sidebar.sidebarContainer().getByText(title, { exact: true }),
    list: (name: SidebarListName) => page.getByTestId(LIST_TEST_IDS[name]),
    row: {
      collections: (name: string) => sidebar.collectionRow(name),
      apiSpecs: (name: string) => apiSpecs.sidebarRow(name),
      mockServers: mockServerRow
    },
    rowActions: {
      collections: (name: string) => sidebar.rowMenu(name, 'collection').trigger(),
      apiSpecs: (name: string) => apiSpecs.sidebarRowActions(name),
      mockServers: (name: string) => mockServerRow(name).getByRole('button', { name: 'Mock server actions' })
    },
    gitRemoteActions: (name: string) => sidebar.gitRemoteRow(name).getByTestId('menu-dropdown'),
    exampleActions: (name: string) => sidebar.example(name).getByTestId('response-example-menu-icon'),
    mockResponsesToggle: (name: string) => mockServerRow(name).getByRole('button', { name: 'Toggle mock responses' }),
    mockResponseRow,
    mockResponseActions: (name: string) => mockResponseRow(name).getByRole('button', { name: 'Mock response actions' }),
    menu: () => page.getByRole('menu'),
    menuItem: (label: string) => page.getByRole('menu').getByRole('menuitem', { name: label })
  };
};

export const expandSidebarSections = async (page: Page, titles: string[]) => {
  await test.step(`Expand the sidebar sections ${titles.join(', ')}`, async () => {
    const { sectionTitle } = buildSidebarRowMenuLocators(page);
    for (const title of titles) {
      await sectionTitle(title).click();
    }
  });
};

export const openMenuFromButton = async (page: Page, row: Locator, button: Locator) => {
  await test.step('Open the row menu from its three-dot button', async () => {
    await waitForPredicate(async () => {
      await row.hover();
      return button.isVisible();
    });
    await button.click();
    await buildSidebarRowMenuLocators(page).menu().waitFor({ state: 'visible' });
  });
};

export const selectCollections = async (page: Page, names: string[]) => {
  await test.step(`Select the collections ${names.join(', ')}`, async () => {
    const sidebar = buildSidebarLocators(page);
    for (const name of names) {
      await sidebar.collection(name).click({ modifiers: [SELECT_MODIFIER] });
    }
  });
};

export const openMenuByRightClick = async (page: Page, row: Locator) => {
  await test.step('Open the row menu with a right click', async () => {
    await row.click({ button: 'right' });
    await buildSidebarRowMenuLocators(page).menu().waitFor({ state: 'visible' });
  });
};

export const closeMenuByClickingOutside = async (page: Page) => {
  await test.step('Close the row menu by clicking outside it', async () => {
    const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.mouse.click(width - 10, height / 2);
    await buildSidebarRowMenuLocators(page).menu().waitFor({ state: 'detached' });
  });
};

export const scrollWithMouseWheel = async (page: Page, target: Locator, deltaY: number) => {
  await test.step(`Turn the mouse wheel by ${deltaY}px`, async () => {
    const box = await target.boundingBox();
    if (!box) throw new Error('Cannot turn the wheel over an element that is not visible');
    await page.mouse.move(box.x + 40, box.y + 12);

    const scrollHandled = await page.evaluateHandle(() => ({
      done: new Promise<void>((resolve) => {
        window.addEventListener('wheel', () => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }, { once: true, capture: true, passive: true });
      })
    }));
    await page.mouse.wheel(0, deltaY);
    await scrollHandled.evaluate(({ done }) => done);
    await scrollHandled.dispose();
  });
};

export const getScrollTop = (list: Locator) => list.evaluate((element) => element.scrollTop);
