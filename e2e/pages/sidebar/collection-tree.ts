import {
  ElectronApplication,
  Locator,
  Page,
  expect,
  test
} from '../../playwright';
import { stubOpenDirectoryDialog } from '../../utils/stubs';
import { waitForPredicate } from '../../utils/wait';
import { buildRequestTabsLocators } from '../app-shell/tabs';
import { buildToastLocators } from '../app-shell/toast';
import { buildCodeMirrorLocators } from '../shared-ui/code-editor';
import { collectionSlug } from '../../../packages/bruno-app/src/utils/collections/collectionSlug';
import { buildFileModeLocators } from '../shared-ui/file-mode';

export type EmptyStateRequestType = 'http' | 'graphql' | 'grpc' | 'websocket';

/**
 * Locators for the sidebar (collections tree) section.
 */
export const buildSidebarLocators = (page: Page) => {
  const itemByName = (name: string): Locator =>
    page.locator('.item-name').and(page.getByTitle(name, { exact: true }));

  const collectionRow = (name: string) => page.getByTestId('sidebar-collection-row').filter({ hasText: name });
  const itemRow = (name: string) => page.getByTestId('sidebar-collection-item-row').filter({ hasText: name });
  const item = (name: string) => page.locator('.collection-item-name').filter({ hasText: name });

  const collectionScope = (name: string) => page.locator(`[data-collection-id="${collectionSlug(name)}"]`);
  const itemRowIn = (collectionName: string, name: string): Locator =>
    collectionScope(collectionName).getByTestId('sidebar-collection-item-row').filter({ has: itemByName(name) });
  const folderScope = (folderName: string) => page.locator(`[data-parent-name="${folderName}"]`);
  const inlineCollectionCreatorRoot = () => page.getByTestId('inline-collection-creator');
  const saveModal = buildFileModeLocators(page).transientSaveModal;
  const newCollectionItem = () => saveModal.card().locator('.new-collection-item');

  return {
    inlineCollectionCreator: {
      root: inlineCollectionCreatorRoot,
      nameInput: () => inlineCollectionCreatorRoot().getByTestId('inline-collection-input'),
      advancedButton: () => inlineCollectionCreatorRoot().getByTestId('inline-collection-advanced-btn'),
      createButton: () => inlineCollectionCreatorRoot().getByTestId('inline-collection-save-btn'),
      cancelButton: () => inlineCollectionCreatorRoot().getByTestId('inline-collection-cancel-btn')
    },
    collectionsContainer: () => page.getByTestId('collections'),
    collectionsScroller: () => page.getByTestId('sidebar-collections-scroller'),
    collection: (name?: string) => name ? page.locator('#sidebar-collection-name').filter({ hasText: name }) : page.locator('#sidebar-collection-name'),
    collectionExact: (name: string) => page.locator('#sidebar-collection-name').and(page.getByTitle(name, { exact: true })),
    item,
    folder: item,
    request: item,
    collectionChevron: (name: string) => collectionRow(name).getByTestId('collection-chevron'),
    folderRequest: (folderName: string, requestName: string) => {
      return page.locator(`[data-parent-name="${folderName}"]`).locator('.collection-item-name').filter({ hasText: requestName });
    },
    // Rows directly under the collection carry no `data-parent-name`; rows inside a folder do.
    collectionRootItem: (collectionName: string, name: string): Locator =>
      page.locator(`[data-collection-id="${collectionSlug(collectionName)}"]:not([data-parent-name])`)
        .locator('.item-name')
        .and(page.getByTitle(name, { exact: true })),
    collectionsActionsMenu: () => page.getByTestId('collections-header-actions-menu'),
    closeAllCollectionsButton: () => page.getByTestId('collections-header-actions-menu-close-all'),
    sortCollectionsMenuItem: () => page.getByTestId('collections-header-actions-menu-sort'),
    saveAllButton: () => page.getByTestId('collections-header-actions-menu-save-all'),
    newCollectionButton: () => page.getByTestId('collections-header-new'),
    openCollectionButton: () => page.getByTestId('collections-header-open'),
    headerTooltip: (text: string) => page.getByRole('tooltip', { name: text, exact: true }),
    // Shown in place of the collections tree when no collection is open.
    noCollectionsMessage: () => page.getByTestId('collections').getByText('No collections found.', { exact: true }),
    noCollectionsCreateLink: () => page.getByTestId('collections').getByText('Create', { exact: true }),
    noCollectionsOpenLink: () => page.getByTestId('collections').getByText('Open', { exact: true }),
    collectionRow,
    collectionRows: () => page.getByTestId('sidebar-collection-row'),
    gitRemoteRow: (name: string) =>
      page.getByTestId('sidebar-git-collection-row').filter({ has: page.getByText(name, { exact: true }) }),
    invalidFilesBadge: (name: string) => collectionRow(name).getByTestId('invalid-files-badge'),
    invalidFilesTooltip: () => page.getByTestId('invalid-files-tooltip'),
    invalidFilesSeeHere: () => page.getByTestId('invalid-files-see-here'),
    folderInvalidFilesBadge: (collectionName: string, folderName: string) =>
      collectionScope(collectionName).getByTestId('sidebar-collection-item-row').filter({ has: itemByName(folderName) }).getByTestId('invalid-files-badge'),
    itemRow,
    itemByName,
    itemsIn: (collectionName: string, name: string): Locator =>
      collectionScope(collectionName).locator('.item-name').and(page.getByTitle(name, { exact: true })),
    itemRowIn,
    collectionItemNames: (collectionName: string): Locator =>
      collectionScope(collectionName).locator('.item-name'),
    folderItemNames: (collectionName: string, folderName: string): Locator =>
      collectionScope(collectionName).and(folderScope(folderName)).locator('.item-name'),

    // "+ Add request" cta inside the empty collection
    emptyStateCta: (collectionName: string): Locator =>
      collectionScope(collectionName).getByTestId('add-request-cta'),
    emptyStateCtaItem: (requestType: EmptyStateRequestType): Locator =>
      page.getByTestId(`add-request-cta-${requestType}`),

    // The "..." menu on a sidebar row. `type` picks the row and the testid prefix:
    // 'item' for a collection item row (`collection-item-menu-*`), 'collection' for a
    // top-level collection row (`collection-actions-*`). Trigger is in the row; items
    // are portaled to <body>, so page-scoped.
    rowMenu: (name: string, type: 'item' | 'collection' = 'item') => {
      const row = type === 'collection' ? collectionRow(name) : itemRow(name);
      const testId = type === 'collection' ? 'collection-actions' : 'collection-item-menu';
      return {
        trigger: () => row.getByTestId(testId),
        item: (action: string) => page.getByTestId(`${testId}-${action}`)
      };
    },
    requestExamplesToggle: (requestName: string) =>
      page.getByTestId('sidebar-collection-item-row').filter({ hasText: requestName }).getByTestId('request-item-chevron'),
    requestExamplesToggleIn: (collectionName: string, requestName: string): Locator =>
      itemRowIn(collectionName, requestName).getByTestId('request-item-chevron'),
    example: (name: string) => page.getByTestId('sidebar-response-example-item').filter({ hasText: name }),
    exampleIn: (collectionName: string, exampleName: string): Locator =>
      collectionScope(collectionName).getByTestId('sidebar-response-example-item').filter({ has: page.getByText(exampleName, { exact: true }) }),
    collectionScope,
    collectionScopeByUid: (collectionUid: string) => page.locator(`[data-collection-uid="${collectionUid}"]`),
    folderScope,
    itemInFolder: (folderName: string, itemName: string): Locator =>
      folderScope(folderName).locator('.item-name').and(page.getByTitle(itemName, { exact: true })),
    scopedItem: function (collectionName: string, itemName: string) {
      return this.collectionScope(collectionName).locator('.item-name').and(page.getByTitle(itemName, { exact: true }));
    },
    dragHandle: () => page.getByTestId('sidebar-drag-handle'),
    dragHandleTooltip: () => page.getByTestId('sidebar-drag-handle-tooltip-title'),
    dragHandleTooltipShortcutKeys: () => page.getByTestId('sidebar-drag-handle-tooltip-shortcut').locator('.keycap'),
    toggleSidebarButton: () => page.getByTestId('toggle-sidebar-button'),
    sidebarContainer: () => page.getByTestId('sidebar'),
    searchToggle: () => page.getByTestId('sidebar-search-toggle'),
    searchInput: () => page.getByTestId('sidebar-search-input'),
    searchMatchCount: () => page.getByTestId('sidebar-search-match-count'),
    searchClear: () => page.getByTestId('sidebar-search-clear-icon'),

    // Modals opened from a sidebar row's "..." menu.
    renameItemModal: {
      nameInput: (): Locator => page.locator('#collection-item-name'),
      submit: (): Locator => page.getByTestId('rename-item-button'),
      filenameEditIcon: (): Locator => page.getByTestId('rename-request-edit-icon')
    },

    newRequestModal: {
      createButton: (): Locator => page.getByTestId('create-new-request-button'),
      filenameEditIcon: (): Locator => page.getByTestId('filename-edit-icon')
    },

    newFolderModal: {
      nameInput: (): Locator => page.getByTestId('new-folder-input')
    },

    ignoreFolderModal: {
      root: (): Locator => page.getByTestId('ignore-folder-modal'),
      confirmButton: (): Locator => page.getByTestId('ignore-folder-modal-submit-btn')
    },

    cloneCollectionModal: {
      nameInput: (): Locator => page.locator('#collection-name'),
      locationInput: (): Locator => page.locator('#collection-location'),
      browseButton: (): Locator => page.getByText('Browse', { exact: true })
    },

    saveRequestModal: {
      modal: (): Locator => page.locator('.bruno-modal-card').filter({ hasText: 'Save Request' }),
      nameInput: (): Locator => page.locator('#request-name'),
      root: saveModal.card,
      emptyState: (): Locator => saveModal.card().getByText('No Collections Yet'),
      newCollectionButton: (): Locator => saveModal.card().getByRole('button', { name: 'New collection' }),
      collectionNameInput: (): Locator => newCollectionItem().getByPlaceholder('Enter collection name'),
      locationInput: (): Locator => newCollectionItem().getByPlaceholder('Select location'),
      browseButton: (): Locator => newCollectionItem().getByRole('button', { name: 'Browse' }),
      createCollectionButton: (): Locator => newCollectionItem().getByRole('button', { name: 'Create', exact: true })
    },

    filesystemName: {
      optionsButton: (): Locator => page.locator('.btn-advanced'),
      showFilesystemNameItem: (): Locator =>
        page.locator('.dropdown-item').filter({ hasText: 'Show Filesystem Name' }),
      fileNameInput: (): Locator => page.locator('#file-name')
    }
  };
};

/**
 * Walks the sidebar to a folder and returns its row, expanding the collection and every parent
 * folder on the way — a collapsed node keeps its children out of the DOM entirely, so a nested
 * folder is unreachable until its ancestors are open. The target folder itself is left as it is.
 * @param page - The Playwright page object
 * @param collectionName - The collection holding the folder
 * @param folderPath - Folder names from the collection root down to the target folder
 * @returns The target folder's `.collection-item-name` row, ready to click, hover or double-click
 */
export const revealFolderRow = async (
  page: Page,
  collectionName: string,
  folderPath: string[]
): Promise<Locator> => {
  return await test.step(`Reveal folder "${folderPath.join('/')}" in "${collectionName}"`, async () => {
    const locators = buildSidebarLocators(page);

    const collectionChevron = locators.collectionChevron(collectionName);
    await expect(collectionChevron).toBeVisible();
    const isCollectionExpanded = await collectionChevron.evaluate((el: HTMLElement) =>
      el.classList.contains('rotate-90')
    );
    if (!isCollectionExpanded) {
      await collectionChevron.click();
    }

    // The sidebar is a flat, virtualized list: rows are siblings rather than nested wrappers, so
    // each level is scoped by `data-collection-id` / `data-parent-name` instead of DOM ancestry.
    let scope = locators.collectionScope(collectionName);
    for (const folderName of folderPath.slice(0, -1)) {
      const row = scope.locator('.collection-item-name').filter({ hasText: folderName }).first();
      await expect(row).toBeVisible();

      const chevron = row.getByTestId('folder-chevron');
      const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
      if (!isExpanded) {
        await chevron.click();
      }
      scope = locators.folderScope(folderName);
    }

    const targetRow = scope
      .locator('.collection-item-name')
      .filter({ hasText: folderPath[folderPath.length - 1] })
      .first();
    await expect(targetRow).toBeVisible();
    return targetRow;
  });
};

/**
 * Ignores a folder from the sidebar.
 * @param page - The Playwright page object
 * @param collectionName - The collection holding the folder
 * @param folderName - The folder to ignore
 * @returns void
 */
export const ignoreFolder = async (page: Page, collectionName: string, folderName: string) => {
  await test.step(`Ignore folder "${folderName}" from its sidebar menu`, async () => {
    const locators = buildSidebarLocators(page);
    const toast = buildToastLocators(page);

    await locators.itemRowIn(collectionName, folderName).click({ button: 'right' });
    await locators.rowMenu(folderName).item('ignore').click();
    await locators.ignoreFolderModal.root().waitFor({ state: 'visible' });
    await locators.ignoreFolderModal.confirmButton().click();
    await locators.ignoreFolderModal.root().waitFor({ state: 'hidden' });
    await toast.byMessage('Folder ignored').first().waitFor({ state: 'visible' });
  });
};

export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 600;

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'bruno.sidebarCollapsed';

// Grab the left edge because the main pane overlaps the handle.
const HANDLE_EDGE_POSITION = { x: 1, y: 10 };

/** Get the sidebar width in pixels (0 when collapsed). */
export const getSidebarWidth = async (page: Page): Promise<number> => {
  return buildSidebarLocators(page).sidebarContainer().evaluate((node: HTMLElement) => node.offsetWidth);
};

/** Get the saved collapsed state ('true', 'false', or null). */
export const getStoredSidebarState = async (page: Page): Promise<string | null> => {
  return page.evaluate((key) => window.localStorage.getItem(key), SIDEBAR_COLLAPSED_STORAGE_KEY);
};

/** Expand the sidebar if collapsed and wait for it to finish opening. */
export const expandSidebar = async (page: Page) => {
  await test.step('Expand sidebar', async () => {
    if ((await getSidebarWidth(page)) === 0) {
      await buildSidebarLocators(page).toggleSidebarButton().click();
    }

    // Wait for the sidebar animation to finish so we get its final width.
    await page.waitForFunction(async () => {
      const node = document.querySelector('[data-testid="sidebar"]') as HTMLElement | null;
      if (!node) return false;

      const readWidth = () => node.getBoundingClientRect().width;
      const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const first = readWidth();
      if (first === 0) return false;

      await nextFrame();
      const second = readWidth();
      await nextFrame();
      const third = readWidth();

      return first === second && second === third;
    });
  });
};

/** Drag the sidebar handle to a horizontal screen position. */
export const dragSidebarTo = async (page: Page, x: number) => {
  await test.step(`Drag sidebar to x=${x}`, async () => {
    const handle = buildSidebarLocators(page).dragHandle();
    await handle.waitFor({ state: 'visible' });

    const box = await handle.boundingBox();
    if (!box) throw new Error('Sidebar drag handle has no bounding box');

    const y = box.y + box.height / 2;

    await page.mouse.move(box.x + HANDLE_EDGE_POSITION.x, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  });
};

/** Move the handle by dx pixels to test small pointer movements. */
export const dragSidebarBy = async (page: Page, dx: number) => {
  await test.step(`Move sidebar handle by ${dx}px`, async () => {
    const handle = buildSidebarLocators(page).dragHandle();
    await handle.waitFor({ state: 'visible' });

    const box = await handle.boundingBox();
    if (!box) throw new Error('Sidebar drag handle has no bounding box');

    const y = box.y + box.height / 2;
    const startX = box.x + HANDLE_EDGE_POSITION.x;

    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX + dx, y);
    await page.mouse.up();
  });
};

/** Hover over the sidebar resize handle. */
export const hoverSidebarHandle = async (page: Page) => {
  await test.step('Hover sidebar handle', async () => {
    await buildSidebarLocators(page).dragHandle().hover({ position: HANDLE_EDGE_POSITION });
  });
};

/**
 * Drags the sidebar's edge until the sidebar is `width` wide, and waits until the layout has
 * settled at that width. The sidebar ignores drags of under 3px, so `width` must be at least that
 * far from the current width, or equal to it.
 * @param page - The Playwright page object
 * @param width - The sidebar width to drag to, between MIN_SIDEBAR_WIDTH and MAX_SIDEBAR_WIDTH
 * @returns void
 */
export const dragSidebarToWidth = async (page: Page, width: number) => {
  const locators = buildSidebarLocators(page);
  // The sidebar sets its width to the pointer's x plus 2px.
  await dragSidebarTo(page, width - 2);

  await expect.poll(() => locators.sidebarContainer().evaluate((node: HTMLElement) => node.offsetWidth)).toBe(width);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
};

/**
 * Locators for folder rows in the sidebar tree.
 */
export const buildFolderLocators = (page: Page) => ({
  chevron: (folderName: string) => page.locator('.collection-item-name').filter({ has: page.getByText(folderName, { exact: true }) }).getByTestId('folder-chevron'),
  postResponseScriptEditor: () => buildCodeMirrorLocators(page).byTestId('folder-post-response-script-editor'),
  preRequestScriptEditor: () => buildCodeMirrorLocators(page).byTestId('folder-pre-request-script-editor'),
  testsEditor: () => buildCodeMirrorLocators(page).byTestId('folder-tests-editor')
});

const buildLocators = (page: Page) => ({
  sidebar: buildSidebarLocators(page),
  folder: buildFolderLocators(page),
  tabs: buildRequestTabsLocators(page)
});

/**
 * Clicks empty space in the sidebar, clearing any multi-selection and its click anchor.
 * @param page - The page object
 * @returns void
 */
export const clickEmptySidebarSpace = async (page: Page) => {
  const locators = buildLocators(page);
  if (!(await locators.sidebar.collectionsContainer().isVisible())) return;
  const listBox = await locators.sidebar.collectionsContainer().boundingBox();
  if (!listBox) {
    throw new Error('collectionsContainer boundingBox is null');
  }
  await page.mouse.click(listBox.x + 10, listBox.y + listBox.height - 10);
};

/**
 * Opens the Collections header "more actions" menu.
 * @param page - The page object
 * @returns void
 */
export const openCollectionsMenu = async (page: Page) => {
  await test.step('Open the Collections menu', async () => {
    const sidebar = buildSidebarLocators(page);
    await sidebar.collectionsActionsMenu().click();
    await sidebar.saveAllButton().waitFor({ state: 'visible' });
  });
};

/**
 * Closes the Collections header "more actions" menu.
 * @param page - The page object
 * @returns void
 */
export const closeCollectionsMenu = async (page: Page) => {
  await test.step('Close the Collections menu', async () => {
    const sidebar = buildSidebarLocators(page);
    await sidebar.collectionsActionsMenu().click();
    await sidebar.saveAllButton().waitFor({ state: 'hidden' });
  });
};

/**
 * Clicks "Save all" in the Collections header menu once it is enabled.
 * @param page - The page object
 * @returns void
 */
export const saveAllFromCollectionsMenu = async (page: Page) => {
  await test.step('Save all from the Collections menu', async () => {
    const sidebar = buildSidebarLocators(page);
    await openCollectionsMenu(page);
    await sidebar.saveAllButton().click();
  });
};

// sidebar is virtualized, opening a request lower in the list scrolls the collection header
// out of the viewport, and Virtuoso unmounts it once it passes the overscan.
// Reset the list to the top so the header row is rendered before we locate it.
export const revealCollectionsTop = async (page: Page) => {
  const scroller = page.getByTestId('sidebar-collections-scroller');
  if (!(await scroller.count())) return;
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
};

export const createCollectionInSaveModal = async (
  page: Page,
  app: ElectronApplication,
  collectionName: string,
  collectionLocation: string
) => {
  await test.step(`Create collection "${collectionName}" from the save modal`, async () => {
    const { saveRequestModal } = buildSidebarLocators(page);

    await saveRequestModal.newCollectionButton().click();
    await saveRequestModal.collectionNameInput().fill(collectionName);

    await stubOpenDirectoryDialog(app, [collectionLocation]);
    await saveRequestModal.browseButton().click();
    const locationSet = await waitForPredicate(
      async () => (await saveRequestModal.locationInput().inputValue()) === collectionLocation,
      { tries: 20 }
    );
    if (!locationSet) {
      throw new Error(`Save modal location was not set to "${collectionLocation}"`);
    }

    await saveRequestModal.createCollectionButton().click();
    // The form closes once the collection is created
    await saveRequestModal.createCollectionButton().waitFor({ state: 'hidden' });
  });
};

/**
 * Expand a folder in the sidebar so its child requests/subfolders become visible.
 * No-op if the folder is already expanded.
 */
export const expandFolder = async (page: Page, folderName: string) => {
  await test.step(`Expand folder "${folderName}"`, async () => {
    const locators = buildLocators(page);
    const chevron = locators.folder.chevron(folderName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (!isExpanded) await chevron.click();
  });
};

export const expandFolderIn = async (page: Page, collectionName: string, folderName: string) => {
  await test.step(`Expand folder "${folderName}" in "${collectionName}"`, async () => {
    const chevron = buildSidebarLocators(page).itemRowIn(collectionName, folderName).getByTestId('folder-chevron');
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (!isExpanded) await chevron.click();
  });
};

/**
 * Collapse a folder in the sidebar so its child requests/subfolders unmount.
 * No-op if the folder is already collapsed.
 */
export const collapseFolder = async (page: Page, folderName: string) => {
  await test.step(`Collapse folder "${folderName}"`, async () => {
    const locators = buildLocators(page);
    const chevron = locators.folder.chevron(folderName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (isExpanded) await chevron.click();
  });
};

export const expandCollection = async (page: Page, collectionName: string) => {
  await test.step(`Expand collection "${collectionName}"`, async () => {
    const locators = buildLocators(page);
    const chevron = locators.sidebar.collectionChevron(collectionName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (!isExpanded) await chevron.click();
  });
};

export const collapseCollection = async (page: Page, collectionName: string) => {
  await test.step(`Collapse collection "${collectionName}"`, async () => {
    const locators = buildLocators(page);
    const chevron = locators.sidebar.collectionChevron(collectionName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (isExpanded) await chevron.click();
  });
};

export type CollectionSortOrder = 'default' | 'alphabetical' | 'reverseAlphabetical';

// The sort item's label names the order a click switches to, so it identifies the current order.
const SORT_LABEL_WHEN_CURRENT: Record<CollectionSortOrder, string> = {
  default: 'Sort A-Z',
  alphabetical: 'Sort Z-A',
  reverseAlphabetical: 'Clear sort'
};

export const setCollectionSortOrder = async (page: Page, order: CollectionSortOrder) => {
  await test.step(`Set collection sort order to "${order}"`, async () => {
    const { sidebar } = buildLocators(page);
    const sortItem = sidebar.sortCollectionsMenuItem();
    const targetLabel = SORT_LABEL_WHEN_CURRENT[order];

    // Three orders in the cycle, so any of them is at most two clicks away.
    for (let attempt = 0; attempt < 3; attempt++) {
      await sidebar.collectionsActionsMenu().click();
      await sortItem.waitFor({ state: 'visible' });
      const label = (await sortItem.innerText()).trim();
      if (label === targetLabel) {
        // The trigger toggles the menu, so a second click closes it without changing anything.
        await sidebar.collectionsActionsMenu().click();
        await sortItem.waitFor({ state: 'hidden' });
        return;
      }
      await sortItem.click();
      await sortItem.waitFor({ state: 'hidden' });
    }
  });
};

export const openSidebarSearch = async (page: Page) => {
  await test.step('Open sidebar search', async () => {
    const { sidebar } = buildLocators(page);
    if (!(await sidebar.searchInput().isVisible())) {
      await sidebar.searchToggle().click();
    }
    await sidebar.searchInput().waitFor({ state: 'visible' });
  });
};

export const closeSidebarSearch = async (page: Page) => {
  await test.step('Close sidebar search', async () => {
    const { sidebar } = buildLocators(page);
    if (!(await sidebar.searchInput().isVisible())) {
      return;
    }
    await sidebar.searchInput().fill('');
    await sidebar.searchToggle().click();
    await sidebar.searchInput().waitFor({ state: 'hidden' });
  });
};

/**
* Navigate to a collection and open a request
* @param page - The page object
* @param collectionName - The name of the collection
* @param requestName - The name of the request
*/
export const openRequest = async (page: Page, collectionName: string, requestName: string, { persist = false } = {}) => {
  await test.step(`Navigate to collection "${collectionName}" and open request "${requestName}"`, async () => {
    const collectionContainer = page.getByTestId('sidebar-collection-row').filter({ hasText: collectionName });
    await collectionContainer.click();
    const request = page
      .locator(`[data-collection-id="${collectionSlug(collectionName)}"]`)
      .getByTestId('sidebar-collection-item-row')
      .filter({ hasText: requestName });
    // The list is virtualized. a row outside the rendered window is absent from the DOM,
    // scroll it into view before interacting.
    await scrollSidebarListTo(page, request);
    if (!persist) {
      await request.click();
    } else {
      await request.dblclick();
    }
  });
};

/**
 * Open a folder's settings tab by clicking on it in the sidebar
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param folderName - The name of the folder
 * @param options - Optional settings (persist: double-click to make tab permanent)
 * @returns void
 */
export const openfolder = async (page: Page, collectionName: string, folderName: string, { persist = false } = {}) => {
  await test.step(`Open folder "${folderName}" in collection "${collectionName}"`, async () => {
    const collectionContainer = page.getByTestId('sidebar-collection-row').filter({ hasText: collectionName });
    await collectionContainer.click();
    const folder = page
      .locator(`[data-collection-id="${collectionSlug(collectionName)}"]`)
      .getByTestId('sidebar-collection-item-row')
      .filter({ hasText: folderName });
    if (!persist) {
      await folder.click();
    } else {
      await folder.dblclick();
    }
  });
};

/**
 * Open a request within a folder
 * Expand a folder in the sidebar and open a nested request.
 * Clicks collection → folder → request explicitly to ensure the tree is expanded.
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param folderName - The name of the folder
 * @param requestName - The name of the request
 */
export const openFolderRequest = async (page: Page, collectionName: string, folderName: string, requestName: string) => {
  await test.step(`Open folder request "${requestName}" in "${folderName}"`, async () => {
    const { sidebar, tabs } = buildLocators(page);
    const collectionRow = sidebar.collectionRow(collectionName);
    await collectionRow.click();
    const folder = sidebar.collectionScope(collectionName).locator('.collection-item-name').filter({ has: page.getByText(folderName, { exact: true }) });
    await folder.waitFor({ state: 'visible' });
    await folder.click();
    const request = sidebar.folderScope(folderName).locator('.collection-item-name').filter({ has: page.getByText(requestName, { exact: true }) });
    await request.waitFor({ state: 'visible' });
    await request.click();
    await expect(tabs.activeRequestTab()).toContainText(requestName);
  });
};

/**
 * Expand or collapse a request's examples in the sidebar. No-op if already in the requested state.
 */
export const toggleRequestExamples = async (page: Page, requestName: string, expand: boolean) => {
  await test.step(`${expand ? 'Expand' : 'Collapse'} examples of request "${requestName}"`, async () => {
    const locators = buildLocators(page);
    const chevron = locators.sidebar.requestExamplesToggle(requestName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (isExpanded !== expand) await chevron.click();
  });
};

export const toggleRequestExamplesIn = async (page: Page, collectionName: string, requestName: string, expand: boolean) => {
  await test.step(`${expand ? 'Expand' : 'Collapse'} examples of request "${requestName}" in "${collectionName}"`, async () => {
    const chevron = buildSidebarLocators(page).requestExamplesToggleIn(collectionName, requestName);
    await chevron.waitFor({ state: 'visible', timeout: 5000 });
    const isExpanded = await chevron.evaluate((el: HTMLElement) => el.classList.contains('rotate-90'));
    if (isExpanded !== expand) await chevron.click();
  });
};

export const openExampleFromSidebar = async (page: Page, requestName: string, exampleName: string, index: number = 0) => {
  const requestRow = page.locator('.collection-item-name').filter({ hasText: requestName }).first();
  const requestBranch = page.locator(`[data-parent-name="${requestName}"]`);
  const exampleRow = requestBranch
    .locator('.collection-item-name')
    .filter({ has: page.locator('.example-icon') })
    .getByText(exampleName, { exact: true })
    .nth(index);

  if (!(await exampleRow.isVisible())) {
    await requestRow.getByTestId('request-item-chevron').click();
  }

  await expect(exampleRow).toBeVisible();
  await exampleRow.click();
};

/**
 * The collections list is virtualized, so a row outside the viewport is not in
 * DOM. Scroll the request to view.

 * @param page - The page object
 * @param target - The row, or a control within a row, to scroll to
 * @returns void
 */
const scrollSidebarListTo = async (page: Page, target: Locator) => {
  const isRendered = () => target.isVisible().catch(() => false);
  if (await isRendered()) return;

  const scroller = page.getByTestId('sidebar-collections-scroller');
  if (!(await scroller.count())) return;
  await scroller.waitFor({ state: 'visible' });

  const viewports = await scroller.evaluate((el) => Math.ceil(el.scrollHeight / el.clientHeight));
  for (let viewport = 0; viewport <= viewports; viewport++) {
    await scroller.evaluate((el, offset) => el.scrollTo({ top: offset * el.clientHeight }), viewport);
    // react-virtuoso mounts rows asynchronously after a scroll, so let it settle before checking.
    await page.waitForTimeout(60);
    if (await isRendered()) return;
  }
};

/**
 * Open a request inside a folder by exact request name.
 * @param page - The page object
 * @param folderName - The name of the folder containing the request
 * @param requestName - The exact name of the request to open
 * @returns void
 */
export const openRequestInFolder = async (page: Page, folderName: string, requestName: string) => {
  await test.step(`Open request "${requestName}" in folder "${folderName}"`, async () => {
    const { sidebar } = buildLocators(page);
    await sidebar.folder(folderName).click();

    const folderWrapper = page.locator(`[data-parent-name="${folderName}"]`);
    const escapedName = requestName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const requestRow = folderWrapper.locator('.collection-item-name').filter({
      has: page.locator('.item-name').filter({ hasText: new RegExp(`^${escapedName}$`) })
    });
    await scrollSidebarListTo(page, requestRow);
    await requestRow.click();
  });
};

/**
 * Clears the sidebar search index and waits until it is empty, so a search test starts from a
 * known state.
 */
export const getSearchIndexSize = (page: Page) =>
  page.evaluate(() => window.ipcRenderer.invoke('datastore:search-index:search_index_size'));

export const clearSearchIndex = async (page: Page) => {
  await test.step('Clear the search index', async () => {
    await page.evaluate(() => window.ipcRenderer.invoke('datastore:search-index:search_index_clear'));
    await expect.poll(() => getSearchIndexSize(page)).toBe(0);
  });
};

/**
 * Resolves once the named collection's row shows its loading spinner. Start it before the action
 * that triggers the mount: a large mount can block the main process, and with it every Playwright
 * command, until the mount is done — so the spinner is watched for inside the page instead.
 */
export const waitForCollectionSpinner = (page: Page, name: string, timeout?: number) =>
  page.waitForFunction(
    (collectionName) => [...document.querySelectorAll('[data-testid="sidebar-collection-row"]')]
      .some((row) => row.textContent?.includes(collectionName) && row.querySelector('.animate-spin')),
    name,
    { timeout }
  );
