import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  IconBrandGit,
  IconClock,
  IconDeviceLaptop,
  IconDownload,
  IconFolder
} from '@tabler/icons';
import Portal from 'components/Portal';
import useKeybinding from 'hooks/useKeybinding';
import { folderResultCleared } from 'providers/ReduxStore/slices/open-collection-modal';
import {
  closeOpenCollectionModal,
  openCollectionModal,
  openDroppedItems
} from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { countOf } from 'providers/ReduxStore/slices/open-collection-modal/folder-results';
import { selectHomePath } from 'providers/ReduxStore/slices/open-collection-modal/selectors';
import { DEFAULT_OPEN_COLLECTION_PAGE, OPEN_COLLECTION_PAGE, OPEN_COLLECTION_SUB_PAGE } from 'utils/common/constants';
import BusyOverlay from './BusyOverlay';
import ChooseFolderNote from './ChooseFolderNote';
import DropOverlay from './DropOverlay';
import ImportHandoff, { useImportHandoff } from './ImportHandoff';
import PageHeader from './PageHeader';
import useDialogFocusTrap from './hooks/useDialogFocusTrap';
import useFileDrop from './hooks/useFileDrop';
import { tildify } from 'utils/common/home-path';
import { focusWhenFocusIsLost, getTabbableElements } from './utils/focus';
import { readDroppedItems } from './utils/dropped-items';
import ChooseFolder from './ChooseFolder';
import Git from './Git';
import Import from './Import';
import SearchLocations from './SearchLocations';
import MyComputer from './MyComputer';
import MyComputerSubtitle from './MyComputer/MyComputerSubtitle';
import Recents from './Recents';
import Sidebar from './Sidebar';
import StyledWrapper from './StyledWrapper';

/**
 * Pages of the Open collection modal, in menu order.
 *
 * @typedef {Object} OpenCollectionPage
 * @property {string} id - Stable id, stored as the current page and used in test ids.
 * @property {string} label - Menu item text.
 * @property {string} title - Page header title.
 * @property {string} [description] - Page header description.
 * @property {React.ComponentType} [subtitle] - Shown in the page header instead of the description. It takes no props.
 * @property {React.ComponentType} icon - Tabler icon shown in the menu.
 * @property {'sources'} [group] - Pages in the group are listed under the Sources heading.
 * @property {React.ComponentType} component - Page body. It takes no props.
 */

/** @type {OpenCollectionPage[]} */
export const OPEN_COLLECTION_PAGES = [
  {
    id: OPEN_COLLECTION_PAGE.RECENTS,
    label: 'Recents',
    title: 'Recents',
    description: 'Collections you recently added to or removed from a workspace',
    icon: IconClock,
    component: Recents
  },
  {
    id: OPEN_COLLECTION_PAGE.CHOOSE_FOLDER,
    label: 'Choose folder',
    title: 'Choose folder',
    description: 'Collections from any folder you pick or drop here',
    icon: IconFolder,
    component: ChooseFolder
  },
  {
    id: OPEN_COLLECTION_PAGE.IMPORT,
    label: 'Import file or URL',
    title: 'Import',
    description: 'Collections from export files and URLs',
    icon: IconDownload,
    component: Import
  },
  {
    id: OPEN_COLLECTION_PAGE.MY_COMPUTER,
    label: 'My computer',
    title: 'My computer',
    subtitle: MyComputerSubtitle,
    icon: IconDeviceLaptop,
    group: 'sources',
    component: MyComputer
  },
  {
    id: OPEN_COLLECTION_PAGE.GIT,
    label: 'Git',
    title: 'Clone from Git',
    description: 'Collections hosted in your GitHub repos or any remote repos',
    icon: IconBrandGit,
    group: 'sources',
    component: Git
  }
];

/**
 * Pages opened from a menu page. The menu does not list them and keeps their parent marked.
 *
 * @typedef {Object} OpenCollectionSubPage
 * @property {string} id - Stable id, stored as the current page and used in test ids.
 * @property {string} parent - Id of the menu page it belongs to. Back returns there.
 * @property {string} title - Page header title.
 * @property {React.ComponentType} component - Page body. It takes no props.
 */

/** @type {OpenCollectionSubPage[]} */
const OPEN_COLLECTION_SUB_PAGES = [
  {
    id: OPEN_COLLECTION_SUB_PAGE.LOCATIONS,
    parent: OPEN_COLLECTION_PAGE.MY_COMPUTER,
    title: 'Locations',
    component: SearchLocations
  }
];

const findPage = (pageId) => [...OPEN_COLLECTION_PAGES, ...OPEN_COLLECTION_SUB_PAGES].find(({ id }) => id === pageId);

export const findOpenCollectionPage = (pageId) => findPage(pageId) || findPage(DEFAULT_OPEN_COLLECTION_PAGE);

const TITLE_ID = 'open-collection-modal-title';

const OpenCollectionDialog = () => {
  const dispatch = useDispatch();
  const importFrom = useImportHandoff();
  const menuPageSlotRef = useRef(null);
  const pageId = useSelector((state) => state.openCollectionModal.page);
  const isOpening = useSelector((state) => state.openCollectionModal.openingId !== null);
  const folderList = useSelector((state) => {
    const { result } = state.openCollectionModal.chooseFolder;
    return result?.type === 'list' ? result : null;
  });
  const homePath = useSelector(selectHomePath);
  const page = findOpenCollectionPage(pageId);
  const menuPage = page.parent ? findOpenCollectionPage(page.parent) : page;
  const SubPage = page.parent ? page.component : null;
  const Subtitle = page.subtitle;
  const [visitedPageIds, setVisitedPageIds] = useState(() => [menuPage.id]);
  if (!visitedPageIds.includes(menuPage.id)) {
    setVisitedPageIds([...visitedPageIds, menuPage.id]);
  }

  const close = useCallback(() => dispatch(closeOpenCollectionModal()), [dispatch]);
  const { dialogRef, attachDialog } = useDialogFocusTrap({ onEscape: close });
  const { showDropOverlay, dropHandlers } = useFileDrop({
    onDrop: (dataTransfer) => importFrom(openDroppedItems(readDroppedItems(dataTransfer, window.ipcRenderer.getFilePath)))
  });

  useEffect(() => {
    const focusTarget = menuPageSlotRef.current.querySelector('[data-focus-on-show]');
    if (focusTarget) {
      focusTarget.focus();
    } else {
      focusWhenFocusIsLost(getTabbableElements(menuPageSlotRef.current)[0]);
    }
  }, [menuPage.id]);

  const showPageFromShortcut = (pageId, options) => {
    dispatch(openCollectionModal(pageId, options));
    queueMicrotask(() => focusWhenFocusIsLost(getTabbableElements(menuPageSlotRef.current)[0]));
    return false;
  };

  useKeybinding('importCollection', () => showPageFromShortcut(OPEN_COLLECTION_PAGE.IMPORT), { scopeRef: dialogRef });
  useKeybinding('openCollection', () => showPageFromShortcut(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER, { pickFolders: true }), { scopeRef: dialogRef });

  const goBack = () => {
    dispatch(openCollectionModal(page.parent));
    queueMicrotask(() => focusWhenFocusIsLost(getTabbableElements(menuPageSlotRef.current)[0]));
  };

  const header = page.id === OPEN_COLLECTION_PAGE.CHOOSE_FOLDER && folderList
    ? {
        title: folderList.folders.length === 1 ? 'Selected folder' : 'Selected folders',
        description: `${countOf(folderList.collections.length, 'collection')} found in ${
          folderList.folders.length === 1 ? tildify(folderList.folders[0], homePath) : countOf(folderList.folders.length, 'folder')
        }`,
        onBack: () => dispatch(folderResultCleared())
      }
    : { title: page.title, description: Subtitle ? <Subtitle /> : page.description, onBack: page.parent ? goBack : undefined };

  return (
    <Portal>
      <StyledWrapper>
        <div className="modal-backdrop" onClick={close} data-testid="open-collection-backdrop" />
        <div
          ref={attachDialog}
          className="modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby={TITLE_ID}
          tabIndex={-1}
          data-testid="open-collection-modal"
          {...dropHandlers}
        >
          <Sidebar titleId={TITLE_ID} pages={OPEN_COLLECTION_PAGES} activePageId={menuPage.id} />
          <div className="modal-main">
            <PageHeader {...header} onClose={close} />
            <ChooseFolderNote />
            <div className="modal-page" data-testid={`open-collection-page-${page.id}`}>
              <div className="modal-page-content" inert={isOpening}>
                {visitedPageIds.map((visitedPageId) => {
                  const visitedPage = findOpenCollectionPage(visitedPageId);
                  const VisitedPage = visitedPage.component;
                  const isMenuPage = visitedPage === menuPage;
                  const isShown = isMenuPage && !SubPage;
                  return (
                    <div
                      key={visitedPage.id}
                      ref={isMenuPage ? menuPageSlotRef : undefined}
                      className="modal-page-slot"
                      hidden={!isShown}
                      inert={!isShown}
                      data-testid={`open-collection-page-slot-${visitedPage.id}`}
                    >
                      <VisitedPage />
                    </div>
                  );
                })}
                {SubPage && <SubPage />}
              </div>
              {isOpening && <BusyOverlay>Opening…</BusyOverlay>}
            </div>
          </div>
          {showDropOverlay && !isOpening && <DropOverlay />}
        </div>
      </StyledWrapper>
    </Portal>
  );
};

const OpenCollectionModal = () => {
  const isOpen = useSelector((state) => state.openCollectionModal.isOpen);
  return <ImportHandoff>{isOpen ? <OpenCollectionDialog /> : null}</ImportHandoff>;
};

export default OpenCollectionModal;
