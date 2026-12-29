import { Locator, Page, test } from '../../playwright';
import { buildOpenCollectionModalLocators, showOpenCollectionModal } from './shell';
import { buildModalLocators } from '../shared-ui/modal';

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
    sshAccessHint: (): Locator => panel().getByTestId('clone-git-repository-ssh-access-hint'),
    branchesNotListedHint: (): Locator =>
      panel().getByText('Branches could not be listed for this repository. Cloning will use the default branch.'),
    inlineBody: (): Locator => panel().getByTestId('clone-git-inline-body'),
    inlineFooter: (): Locator => panel().getByTestId('clone-git-inline-footer'),
    confirmButton: (): Locator => panel().getByTestId('clone-git-inline-confirm'),
    cancelButton: (): Locator => panel().getByTestId('clone-git-inline-cancel'),
    backButton: (): Locator => panel().getByTestId('clone-git-repository-modal-back-btn'),
    cloneFailed: (): Locator => panel().getByText('Cloning failed', { exact: true }),
    cloneErrorDialog: (): Locator => buildModalLocators(page).byTitle('Error'),
    repoHeader: (): Locator => panel().getByTestId('clone-git-repo-header'),
    repoHeaderName: (): Locator => panel().getByTestId('clone-git-repo-header-name'),
    selectionHeading: (): Locator => panel().getByTestId('selection-heading'),
    searchInput: (): Locator => panel().getByTestId('selection-search-input'),
    selectAll: (): Locator => panel().getByTestId('selection-select-all-toggle'),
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

const CLOSE_CLICK_TIMEOUT = 1000;

export const closeCloneErrorDialog = async (page: Page) => {
  await test.step('Close the clone error dialog', async () => {
    const dialog = buildGitPageLocators(page).cloneErrorDialog();
    await dialog.waitFor({ state: 'visible' });
    // The dialog is a toast: it may close itself before this click, and only stays open while hovered.
    await dialog.getByTestId('modal-close-button').click({ timeout: CLOSE_CLICK_TIMEOUT }).catch(() => {});
    await dialog.waitFor({ state: 'hidden' });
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

export const getInlineFooterLine = async (page: Page) => {
  const gitPage = buildGitPageLocators(page);
  const footer = gitPage.inlineFooter();
  await footer.waitFor({ state: 'visible' });
  const footerBox = await footer.boundingBox();
  const panelBox = await gitPage.panel().boundingBox();
  const borderTopWidth = await footer.evaluate((element) => getComputedStyle(element).borderTopWidth);
  return {
    borderTopWidth,
    footerLeft: footerBox.x,
    footerRight: footerBox.x + footerBox.width,
    panelLeft: panelBox.x,
    panelRight: panelBox.x + panelBox.width
  };
};

export const getBackButtonLook = async (page: Page) => {
  const back = buildGitPageLocators(page).backButton();
  await back.waitFor({ state: 'visible' });
  return back.evaluate((element) => ({
    hasIcon: element.querySelector('svg') !== null,
    borderColor: getComputedStyle(element).borderTopColor
  }));
};

export const getSelectedCountColors = async (page: Page) => {
  const count = buildGitPageLocators(page).selectedCount();
  await count.waitFor({ state: 'visible' });
  return count.evaluate((element) => ({
    text: getComputedStyle(element).color,
    number: getComputedStyle(element.querySelector('span')).color
  }));
};

export const getSearchBoxLook = async (search: Locator) => {
  await search.waitFor({ state: 'visible' });
  return search.evaluate((input) => {
    const icon = input.parentElement.querySelector('svg');
    return {
      height: input.getBoundingClientRect().height,
      fontSize: getComputedStyle(input).fontSize,
      fontFamily: getComputedStyle(input).fontFamily,
      placeholderFontSize: getComputedStyle(input, '::placeholder').fontSize,
      placeholderFontFamily: getComputedStyle(input, '::placeholder').fontFamily,
      iconWidth: icon ? icon.getBoundingClientRect().width : 0
    };
  });
};

export const getSelectAllMark = async (page: Page) => {
  const selectAll = buildGitPageLocators(page).selectAll();
  await selectAll.waitFor({ state: 'visible' });
  return selectAll.evaluate((element) => {
    const input = element.querySelector('input');
    const mark = input?.parentElement?.querySelector('svg');
    return { indeterminate: Boolean(input?.indeterminate), markWidth: mark ? mark.getBoundingClientRect().width : 0 };
  });
};
