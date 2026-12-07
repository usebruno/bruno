import { Locator, Page, test } from '../../playwright';
import { buildOpenCollectionModalLocators, showOpenCollectionModal } from './shell';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const buildGitPageLocators = (page: Page) => {
  const panel = (): Locator => page.getByTestId('open-collection-git-panel');
  const collectionList = (): Locator => panel().getByTestId('selection-list');
  const collectionRows = (): Locator => collectionList().getByRole('listitem');
  const skippedWarning = (): Locator => panel().getByTestId('skipped-paths-warning');

  return {
    panel,
    tabs: (): Locator => page.getByTestId('open-collection-git-tabs'),
    tab: (id: string): Locator => page.getByTestId(`open-collection-git-tab-${id}`),
    urlInput: (): Locator => panel().getByTestId('clone-git-repository-url'),
    urlHint: (): Locator => panel().getByTestId('clone-git-repository-url-hint'),
    urlError: (): Locator => panel().getByTestId('clone-git-repository-url-error'),
    locationInput: (): Locator => panel().getByLabel('Clone to location', { exact: true }),
    branchSelect: (): Locator => panel().getByTestId('clone-git-repository-branch-select'),
    branchList: (): Locator => panel().getByTestId('clone-git-repository-branch-select-listbox'),
    branchOption: (name: string): Locator =>
      panel().getByTestId('clone-git-repository-branch-select-listbox').getByRole('option', { name, exact: true }),
    inlineBody: (): Locator => panel().getByTestId('clone-git-inline-body'),
    inlineFooter: (): Locator => panel().getByTestId('clone-git-inline-footer'),
    confirmButton: (): Locator => panel().getByTestId('clone-git-inline-confirm'),
    cancelButton: (): Locator => panel().getByTestId('clone-git-inline-cancel'),
    selectedCount: (): Locator => panel().getByTestId('clone-git-selected-count'),
    skippedWarning,
    skippedDetailsButton: (): Locator => skippedWarning().getByRole('button', { name: 'View Details', exact: true }),
    skippedPath: (name: string): Locator => skippedWarning().getByTestId('skipped-paths-warning-item').filter({ hasText: name }),
    collectionList,
    collectionRows,
    collectionCheckbox: (name: string): Locator =>
      collectionRows()
        .filter({ has: page.getByTestId('selection-item-title').filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) }) })
        .getByRole('checkbox'),
    collectionRow: (name: string): Locator =>
      collectionRows().filter({
        has: page.getByTestId('selection-item-title').filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) })
      })
  };
};

export const openGitPage = async (page: Page) => {
  await showOpenCollectionModal(page, 'git');
  await test.step('Show the From Git repo URL tab when the Git page has tabs', async () => {
    const gitPage = buildGitPageLocators(page);
    if (await gitPage.tabs().isVisible()) {
      await gitPage.tab('git-url').click();
    }
    await gitPage.panel().waitFor({ state: 'visible' });
  });
};

export const openBranchList = async (page: Page) => {
  await test.step('Open the branch list', async () => {
    const gitPage = buildGitPageLocators(page);
    await gitPage.branchSelect().click();
    await gitPage.branchList().waitFor({ state: 'visible' });
  });
};

export const getFormFieldHeights = async (page: Page): Promise<number[]> => {
  const gitPage = buildGitPageLocators(page);
  const fields = [gitPage.urlInput(), gitPage.locationInput(), gitPage.branchSelect()];
  await Promise.all(fields.map((field) => field.waitFor({ state: 'visible' })));
  const boxes = await Promise.all(fields.map((field) => field.boundingBox()));
  return boxes.map((box) => box?.height ?? 0);
};

export const getBranchListPlacement = async (page: Page) => {
  const gitPage = buildGitPageLocators(page);
  const trigger = await gitPage.branchSelect().boundingBox();
  const list = await gitPage.branchList().boundingBox();
  const dialog = await buildOpenCollectionModalLocators(page).root().boundingBox();
  return {
    triggerTop: trigger.y,
    triggerBottom: trigger.y + trigger.height,
    listTop: list.y,
    listBottom: list.y + list.height,
    listHeight: list.height,
    dialogTop: dialog.y,
    dialogBottom: dialog.y + dialog.height
  };
};

export const scrollGitPageForm = async (page: Page, deltaY: number) => {
  await test.step('Scroll the Git page form', async () => {
    const urlBox = await buildGitPageLocators(page).urlInput().boundingBox();
    await page.mouse.move(urlBox.x + urlBox.width / 2, urlBox.y + urlBox.height / 2);
    await page.mouse.wheel(0, deltaY);
  });
};

const isScrollable = (locator: Locator): Promise<boolean> =>
  locator.evaluate((element) => element.scrollHeight > element.clientHeight);

export const isGitPagePanelScrollable = (page: Page): Promise<boolean> => isScrollable(buildGitPageLocators(page).panel());

export const isInlineBodyScrollable = (page: Page): Promise<boolean> => isScrollable(buildGitPageLocators(page).inlineBody());

export const isCollectionListScrollable = (page: Page): Promise<boolean> =>
  isScrollable(buildGitPageLocators(page).collectionList());

export const isBranchListScrollable = (page: Page): Promise<boolean> => isScrollable(buildGitPageLocators(page).branchList());

export const getCollectionListAndFooterEdges = async (page: Page) => {
  const gitPage = buildGitPageLocators(page);
  const list = await gitPage.collectionList().boundingBox();
  const footer = await gitPage.inlineFooter().boundingBox();
  return { listBottom: list.y + list.height, footerTop: footer.y };
};

export const getCollectionListAndSkippedWarningEdges = async (page: Page) => {
  const gitPage = buildGitPageLocators(page);
  const list = await gitPage.collectionList().boundingBox();
  const warning = await gitPage.skippedWarning().boundingBox();
  return { listBottom: list.y + list.height, warningTop: warning.y };
};

export const countCollectionRowsInView = async (page: Page): Promise<number> => {
  const locators = buildGitPageLocators(page);
  const listBox = await locators.collectionList().boundingBox();
  if (!listBox) {
    return 0;
  }
  return locators.collectionRows().evaluateAll((rows, list) => {
    const top = Math.max(0, list.y);
    const bottom = Math.min(window.innerHeight, list.y + list.height);
    return rows.filter((row) => {
      const rect = row.getBoundingClientRect();
      return rect.top >= top && rect.bottom <= bottom;
    }).length;
  }, listBox);
};
