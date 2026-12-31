import { Page, test, expect } from '../../playwright';

export const buildTabGroupSwitcherLocators = (page: Page) => ({
  button: () => page.getByTestId('tab-groups-badge'),
  panel: () => page.getByTestId('tab-groups-menu'),
  search: () => page.getByTestId('tab-groups-search'),
  allTabsRow: () => page.getByTestId('tab-all-row'),
  closeAllTabsButton: () => page.getByTestId('tab-all-row-close'),
  collectionRow: (name: string) => page.getByTestId('tab-collection-row').filter({ hasText: name }),
  collectionRowCount: (name: string) => page.getByTestId('tab-collection-row').filter({ hasText: name }).getByTestId('tab-collection-row-count'),
  closeCollectionTabsButton: (name: string) => page.getByTestId('tab-collection-row').filter({ hasText: name }).getByTestId('tab-collection-row-close'),
  openTabsToggle: () => page.getByTestId('tab-groups-open-tabs-toggle'),
  openTabRows: () => page.getByTestId('tab-groups-open-tab')
});

export const openTabGroupSwitcher = async (page: Page) => {
  await test.step('Open the tab group switcher', async () => {
    const switcher = buildTabGroupSwitcherLocators(page);
    if (!(await switcher.panel().isVisible())) {
      await switcher.button().click();
    }
    await expect(switcher.panel()).toBeVisible();
  });
};

export const showAllTabs = async (page: Page) => {
  await test.step('Show all tabs', async () => {
    await openTabGroupSwitcher(page);
    await buildTabGroupSwitcherLocators(page).allTabsRow().click();
  });
};

export const showTabsOfCollection = async (page: Page, collectionName: string) => {
  await test.step(`Show the tabs of ${collectionName}`, async () => {
    await openTabGroupSwitcher(page);
    await buildTabGroupSwitcherLocators(page).collectionRow(collectionName).click();
  });
};
