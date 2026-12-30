import React, { useState, useRef, useMemo, lazy } from 'react';
import LazyLoad from 'components/LazyLoad';
import classnames from 'classnames';
import { uuid } from 'utils/common';
import { useDrop, useDrag } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import {
  IconChevronRight,
  IconDots,
  IconFilePlus,
  IconFolderPlus,
  IconCopy,
  IconClipboard,
  IconPlayerPlay,
  IconEdit,
  IconShare,
  IconFoldDown,
  IconX,
  IconSettings,
  IconTerminal2,
  IconFolder,
  IconBook,
  IconServer,
  IconFileArrowRight,
  IconAppWindow
} from '@tabler/icons';
import OpenAPISyncIcon from 'components/Icons/OpenAPISync';
import { toggleCollection, collapseFullCollection, clearSidebarSelection } from 'providers/ReduxStore/slices/collections';
import { mountCollection, moveCollectionAndPersist, handleMultipleCollectionItemsDrop, pasteItem, showInFolder, saveCollectionSecurityConfig, runWithMountedCollections, dropItemsWithMountedCollections, dropPendingMountAction } from 'providers/ReduxStore/slices/collections/actions';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { addTab, makeTabPermanent } from 'providers/ReduxStore/slices/tabs';
import { setFocusedSidebarPath } from 'providers/ReduxStore/slices/app';
import toast from 'react-hot-toast';
import { isPathExternalToBasePath } from 'utils/common/path';
import { doesCollectionHaveItemsMatchingSearchText } from 'utils/collections/search';
import { getSortedDraggedItems } from 'utils/collections';
import { isTabForItemActive } from 'src/selectors/tab';
import { makeSelectInvalidItemCountForCollection, selectMountingTooltip, selectCollectionByUid } from 'src/selectors/collections';
import { SIDEBAR_MOUNTING_TOOLTIP_ID } from 'utils/common/constants';

import StyledWrapper from './StyledWrapper';
import InvalidFilesBadge from '../InvalidFilesBadge';
import { getRevealInFolderLabel } from 'utils/common/platform';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';
import ActionIcon from 'ui/ActionIcon';
import MenuDropdown from 'ui/MenuDropdown';
import Spinner from 'ui/Spinner';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import useKeybinding from 'hooks/useKeybinding';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';
import { useIsMockServerEnabled } from 'utils/mock-server/is-enabled';
import useSidebarSelectionClick from 'hooks/useSidebarSelectionClick';
import { startBlockedDragTracking } from 'utils/dragBlockedCursor';

const NewRequest = lazy(() => import('components/Sidebar/NewRequest'));
const NewFolder = lazy(() => import('components/Sidebar/NewFolder'));
const NewApp = lazy(() => import('components/Sidebar/NewApp'));
const RemoveCollections = lazy(() => import('../RemoveCollections'));
const MoveToWorkspace = lazy(() => import('../MoveToWorkspace'));
const RenameCollection = lazy(() => import('../RenameCollection'));
const CloneCollection = lazy(() => import('../CloneCollection'));
const ShareCollection = lazy(() => import('components/ShareCollection/index'));
const GenerateDocumentation = lazy(() => import('../GenerateDocumentation'));
const CreateMockServerModal = lazy(() => import('components/MockServer/CreateMockServerModal'));

const CollectionRow = ({ collection, searchText, isSearchCollapsed, toggleSearchCollection, openBulkMenu, children, isCollectionMultiDragDisabled, multiDragCollections }) => {
  const isMockServerEnabled = useIsMockServerEnabled();
  const { dropdownContainerRef } = useSidebarAccordion();
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [showNewRequestModal, setShowNewRequestModal] = useState(false);
  const [showNewAppModal, setShowNewAppModal] = useState(false);
  const [showRenameCollectionModal, setShowRenameCollectionModal] = useState(false);
  const [showCloneCollectionModalOpen, setShowCloneCollectionModalOpen] = useState(false);
  const [showShareCollectionModal, setShowShareCollectionModal] = useState(false);
  const [showGenerateDocumentationModal, setShowGenerateDocumentationModal] = useState(false);
  const [showRemoveCollectionModal, setShowRemoveCollectionModal] = useState(false);
  const [showMoveToWorkspaceModal, setShowMoveToWorkspaceModal] = useState(false);
  const [showCreateMockServerModal, setShowCreateMockServerModal] = useState(false);
  const [dropType, setDropType] = useState(null);
  const [isKeyboardFocused, setIsKeyboardFocused] = useState(false);
  const dispatch = useDispatch();
  const isLoading = collection.isLoading || collection.mountStatus === 'mounting';
  const selectInvalidItemCount = useMemo(makeSelectInvalidItemCountForCollection, []);
  const invalidItemCount = useSelector((state) => selectInvalidItemCount(state, collection.uid));
  const mountingTooltip = useSelector((state) => selectMountingTooltip(state, collection.uid));
  const collectionRef = useRef(null);

  const selectIsCollectionFocused = useMemo(() => isTabForItemActive({ itemUid: collection.uid }), [collection.uid]);
  const isCollectionFocused = useSelector(selectIsCollectionFocused);
  const { hasCopiedItems } = useSelector((state) => state.app.clipboard);
  const selectedSidebarUids = useSelector((state) => state.collections.selectedSidebarUids);
  const isSelected = selectedSidebarUids.includes(collection.uid);
  const isMultiSelected = isSelected && selectedSidebarUids.length > 1;
  const handleSelectionClick = useSidebarSelectionClick({ uid: collection.uid, searchText });
  const menuDropdownRef = useRef(null);

  // 'Move into Workspace' is available for collections opened from outside the current workspace.
  const activeWorkspace = useSelector((state) =>
    state.workspaces.workspaces.find((w) => w.uid === state.workspaces.activeWorkspaceUid)
  );
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const collectionSortOrder = useSelector((state) => state.collections.collectionSortOrder);
  const store = useStore();
  const isMoveToWorkspaceVisible = isPathExternalToBasePath(activeWorkspace?.pathname, collection.pathname);

  const isDragDisabled = isMultiSelected && isCollectionMultiDragDisabled;
  const multiDragItems = isMultiSelected ? multiDragCollections : null;

  // Open the OpenAPI Sync tab
  const openOpenAPISyncTab = () => {
    ensureCollectionIsMounted();
    dispatch(
      addTab({
        uid: uuid(),
        collectionUid: collection.uid,
        type: 'openapi-sync'
      })
    );
  };

  const openMockServerDashboard = () => {
    ensureCollectionIsMounted();
    setShowCreateMockServerModal(true);
  };

  const handleRun = () => {
    dispatch(
      addTab({
        uid: uuid(),
        collectionUid: collection.uid,
        type: 'collection-runner'
      })
    );
  };

  const ensureCollectionIsMounted = () => {
    const { mountStatus } = selectCollectionByUid(store.getState(), collection.uid) || collection;
    if (mountStatus === 'mounted' || mountStatus === 'mounting') {
      return;
    }
    dispatch(mountCollection({
      collectionUid: collection.uid,
      collectionPathname: collection.pathname,
      brunoConfig: collection.brunoConfig
    })).catch((error) => {
      console.error('Failed to mount collection', error);
      toast.error('Failed to mount collection');
    });
  };

  const hasSearchText = searchText && searchText?.trim()?.length;
  const collectionIsCollapsed = hasSearchText ? isSearchCollapsed : collection.collapsed;

  const iconClassName = classnames({
    'rotate-90': !collectionIsCollapsed
  });

  const handleClick = (event) => {
    if (handleSelectionClick(event)) return;
    if (event.detail != 1) return;

    // Check if the click came from the chevron icon
    const isChevronClick = event.target.closest('svg')?.classList.contains('chevron-icon');

    ensureCollectionIsMounted();

    if (collection.collapsed) {
      dispatch(toggleCollection(collection.uid));
      // Set default jsSandboxMode to 'safe' if not present and save to disk
      if (!collection.securityConfig?.jsSandboxMode) {
        dispatch(saveCollectionSecurityConfig(collection.uid, {
          jsSandboxMode: 'safe'
        }));
      }
    }

    if (!isChevronClick) {
      dispatch(
        addTab({
          uid: collection.uid,
          collectionUid: collection.uid,
          type: 'collection-settings'
        })
      );
    }
  };

  const handleDoubleClick = (_event) => {
    dispatch(makeTabPermanent({ uid: collection.uid }));
  };

  const handleCollectionCollapse = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (hasSearchText) {
      toggleSearchCollection(collection.uid);
      return;
    }
    ensureCollectionIsMounted();
    dispatch(toggleCollection(collection.uid));
  };

  // prevent the parent's double-click handler from firing
  const handleCollectionDoubleClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const handleRightClick = (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (mountingTooltip) return;

    if (isMultiSelected) {
      openBulkMenu(event);
      return;
    }

    // Otherwise, show the regular menu dropdown
    const _menuDropdown = menuDropdownRef.current;
    if (_menuDropdown) {
      _menuDropdown.toggle();
    }
  };

  const handleCollapseFullCollection = () => {
    if (hasSearchText) {
      if (!isSearchCollapsed) toggleSearchCollection(collection.uid);
      return;
    }
    dispatch(collapseFullCollection({ collectionUid: collection.uid }));
  };

  const viewCollectionSettings = () => {
    dispatch(
      addTab({
        uid: collection.uid,
        collectionUid: collection.uid,
        type: 'collection-settings'
      })
    );
  };

  const handleShowInFolder = () => {
    dispatch(showInFolder(collection.pathname)).catch((error) => {
      console.error('Error opening the folder', error);
      toast.error('Error opening the folder');
    });
  };

  const handlePasteItem = () => {
    dispatch(pasteItem(collection.uid, null))
      .then(() => {
        toast.success('Item pasted successfully');
      })
      .catch((err) => {
        toast.error(err ? err.message : 'An error occurred while pasting the item');
      });
  };

  const getKeybindingDisplayText = useKeybindingDisplayText();

  // Sidebar shortcuts — only active when this collection has keyboard focus
  useKeybinding('cloneItem', () => {
    setShowCloneCollectionModalOpen(true);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('renameItem', () => {
    setShowRenameCollectionModal(true);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('pasteItem', () => {
    handlePasteItem();
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('newRequest', () => {
    ensureCollectionIsMounted();
    setShowNewRequestModal(true);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  const handleFocus = () => {
    setIsKeyboardFocused(true);
    dispatch(setFocusedSidebarPath(collection.pathname));
  };

  const handleBlur = () => {
    setIsKeyboardFocused(false);
    dispatch(setFocusedSidebarPath(null));
  };

  const isCollectionItem = (itemType) => {
    return itemType === 'collection-item';
  };

  const [{ isDragging }, drag, dragPreview] = useDrag({
    type: 'collection',
    item: {
      ...collection,
      wasSelected: isSelected,
      ...(multiDragItems ? { multiSelectedItems: multiDragItems } : {})
    },
    canDrag: !isDragDisabled,
    collect: (monitor) => ({
      isDragging: monitor.isDragging()
    }),
    options: {
      dropEffect: 'move'
    }
  });

  const [{ isOver }, drop] = useDrop({
    accept: ['collection', 'collection-item'],
    hover: (_draggedItem, monitor) => {
      const itemType = monitor.getItemType();
      if (isCollectionItem(itemType)) {
        // For collection items, always show full highlight (inside drop)
        setDropType('inside');
      } else {
        // For collections, show line indicator (above drop)
        setDropType('above');
      }
    },
    drop: async (draggedItem, monitor) => {
      const itemType = monitor.getItemType();
      if (isCollectionItem(itemType) && hasSearchText) {
        dispatch(dropItemsWithMountedCollections({
          collectionUid: collection.uid,
          targetPathname: collection.pathname,
          draggedItems: getSortedDraggedItems({
            draggedItem,
            allCollections: store.getState().collections.collections,
            workspaces,
            activeWorkspace,
            collectionSortOrder,
            searchText
          }),
          dropType: 'inside',
          canDrop: (dragged) => dragged.uid !== collection.uid
        }));
        if (draggedItem.wasSelected) {
          dispatch(clearSidebarSelection());
        }
      } else if (isCollectionItem(itemType)) {
        // Lazy-unmounted workspace collections are droppable in the sidebar but
        // have no watcher yet — mount first so the move writes through and the UI updates.
        if (collection.mountStatus !== 'mounted' && collection.mountStatus !== 'mounting') {
          try {
            await dispatch(mountCollection({
              collectionUid: collection.uid,
              collectionPathname: collection.pathname,
              brunoConfig: collection.brunoConfig
            }));
          } catch (error) {
            console.error('Failed to mount collection', error);
            toast.error('Failed to mount collection');
            setDropType(null);
            return;
          }
        }

        const draggedItems = getSortedDraggedItems({
          draggedItem,
          allCollections: store.getState().collections.collections,
          workspaces,
          activeWorkspace,
          collectionSortOrder,
          searchText
        });

        const validDraggedItems = draggedItems.filter((dragged) => dragged.uid !== collection.uid);

        if (validDraggedItems.length > 0) {
          dispatch(handleMultipleCollectionItemsDrop({ targetItem: collection, draggedItems: validDraggedItems, dropType: 'inside', collectionUid: collection.uid }));
        }

        if (draggedItem.wasSelected) {
          dispatch(clearSidebarSelection());
        }
      } else {
        const draggedItems = getSortedDraggedItems({
          draggedItem,
          allCollections: store.getState().collections.collections,
          workspaces,
          activeWorkspace,
          collectionSortOrder,
          searchText
        });

        const validDraggedItems = draggedItems.filter((dragged) => dragged.uid !== collection.uid);

        for (const dragged of validDraggedItems) {
          await dispatch(moveCollectionAndPersist({ draggedItem: dragged, targetItem: collection }));
        }

        if (draggedItem.wasSelected) {
          dispatch(clearSidebarSelection());
        }
      }
      setDropType(null);
    },
    canDrop: (draggedItem) => {
      if (draggedItem.uid === collection.uid) return false;
      return !draggedItem.multiSelectedItems?.some((i) => i.uid === collection.uid);
    },
    collect: (monitor) => ({
      isOver: monitor.isOver()
    })
  });

  drag(drop(collectionRef));
  dragPreview(getEmptyImage(), { captureDraggingState: true });

  const collectionRowClassName = classnames(
    'flex py-1 collection-name items-center relative',
    {
      'item-hovered': isOver && dropType === 'above', // For collection-to-collection moves (show line)
      'drop-target': isOver && dropType === 'inside', // For collection-item drops (highlight full area)
      'collection-focused-in-tab': isCollectionFocused && !isKeyboardFocused,
      'collection-keyboard-focused': isKeyboardFocused,
      'collection-selected': isSelected,
      'drag-disabled': isDragDisabled
    }
  );

  const allMenuItems = [
    {
      id: 'new-request',
      leftSection: IconFilePlus,
      label: 'New Request',
      shortcut: getKeybindingDisplayText('newRequest'),
      onClick: () => {
        ensureCollectionIsMounted();
        setShowNewRequestModal(true);
      }
    },
    {
      id: 'new-folder',
      leftSection: IconFolderPlus,
      label: 'New Folder',
      onClick: () => {
        ensureCollectionIsMounted();
        setShowNewFolderModal(true);
      }
    },
    {
      id: 'new-app',
      leftSection: IconAppWindow,
      label: 'New App',
      onClick: () => {
        ensureCollectionIsMounted();
        setShowNewAppModal(true);
      }
    },
    {
      id: 'run',
      leftSection: IconPlayerPlay,
      label: 'Run',
      onClick: () => {
        ensureCollectionIsMounted();
        handleRun();
      }
    },
    {
      id: 'clone',
      leftSection: IconCopy,
      label: 'Clone',
      testId: 'clone-collection',
      shortcut: getKeybindingDisplayText('cloneItem'),
      onClick: () => {
        setShowCloneCollectionModalOpen(true);
      }
    },
    {
      id: 'sync-openapi',
      leftSection: OpenAPISyncIcon,
      label: 'OpenAPI',
      onClick: openOpenAPISyncTab
    },
    ...(hasCopiedItems
      ? [
          {
            id: 'paste',
            leftSection: IconClipboard,
            label: 'Paste',
            shortcut: getKeybindingDisplayText('pasteItem'),
            onClick: handlePasteItem
          }
        ]
      : []),
    {
      id: 'rename',
      leftSection: IconEdit,
      label: 'Rename',
      shortcut: getKeybindingDisplayText('renameItem'),
      onClick: () => {
        setShowRenameCollectionModal(true);
      }
    },
    {
      id: 'share',
      leftSection: IconShare,
      label: 'Share',
      onClick: () => {
        ensureCollectionIsMounted();
        setShowShareCollectionModal(true);
      }
    },
    {
      id: 'generate-docs',
      leftSection: IconBook,
      label: 'Generate Docs',
      onClick: () => {
        ensureCollectionIsMounted();
        setShowGenerateDocumentationModal(true);
      }
    },
    {
      id: 'collapse',
      leftSection: IconFoldDown,
      label: 'Collapse',
      onClick: handleCollapseFullCollection
    },
    {
      id: 'show-in-folder',
      leftSection: IconFolder,
      label: getRevealInFolderLabel(),
      onClick: handleShowInFolder
    },
    ...(isMockServerEnabled ? [{
      id: 'create-mock-server',
      leftSection: IconServer,
      label: 'Create Mock server',
      onClick: openMockServerDashboard
    }] : []),
    {
      id: 'divider-1',
      type: 'divider'
    },
    {
      id: 'settings',
      leftSection: IconSettings,
      label: 'Settings',
      onClick: viewCollectionSettings
    },
    {
      id: 'terminal',
      leftSection: IconTerminal2,
      label: 'Open in Terminal',
      shortcut: getKeybindingDisplayText('openTerminal'),
      onClick: async () => {
        const collectionCwd = collection.pathname;
        await openDevtoolsAndSwitchToTerminal(dispatch, collectionCwd);
      }
    },
    ...(isMoveToWorkspaceVisible
      ? [
          {
            id: 'move-to-workspace',
            leftSection: IconFileArrowRight,
            label: 'Move into Workspace',
            testId: 'move-collection-to-workspace',
            onClick: () => {
              setShowMoveToWorkspaceModal(true);
            }
          }
        ]
      : []),
    {
      id: 'remove',
      leftSection: IconX,
      label: 'Remove',
      onClick: () => {
        setShowRemoveCollectionModal(true);
      }
    }
  ];

  const menuItemIdsWithoutMount = ['collapse', 'show-in-folder', 'remove'];
  const menuItems = allMenuItems.map((menuItem) => {
    if (!menuItem.onClick) return menuItem;
    if (!hasSearchText || menuItemIdsWithoutMount.includes(menuItem.id)) {
      return {
        ...menuItem,
        onClick: () => {
          dropPendingMountAction();
          menuItem.onClick();
        }
      };
    }
    return { ...menuItem, onClick: () => dispatch(runWithMountedCollections([collection.uid], () => menuItem.onClick())) };
  });

  if (searchText && searchText.length) {
    if (!doesCollectionHaveItemsMatchingSearchText(collection, searchText)) {
      return null;
    }
  }

  return (
    <StyledWrapper className="flex flex-col">
      {showNewRequestModal && (
        <LazyLoad>
          <NewRequest collectionUid={collection.uid} onClose={() => setShowNewRequestModal(false)} />
        </LazyLoad>
      )}
      {showNewFolderModal && (
        <LazyLoad>
          <NewFolder collectionUid={collection.uid} onClose={() => setShowNewFolderModal(false)} />
        </LazyLoad>
      )}
      {showNewAppModal && (
        <LazyLoad>
          <NewApp collectionUid={collection.uid} onClose={() => setShowNewAppModal(false)} />
        </LazyLoad>
      )}
      {showRenameCollectionModal && (
        <LazyLoad>
          <RenameCollection collectionUid={collection.uid} onClose={() => setShowRenameCollectionModal(false)} />
        </LazyLoad>
      )}
      {showRemoveCollectionModal && (
        <LazyLoad>
          <RemoveCollections collectionUid={collection.uid} onClose={() => setShowRemoveCollectionModal(false)} />
        </LazyLoad>
      )}
      {showMoveToWorkspaceModal && (
        <LazyLoad>
          <MoveToWorkspace collectionUid={collection.uid} onClose={() => setShowMoveToWorkspaceModal(false)} />
        </LazyLoad>
      )}
      {showShareCollectionModal && (
        <LazyLoad>
          <ShareCollection collectionUid={collection.uid} onClose={() => setShowShareCollectionModal(false)} />
        </LazyLoad>
      )}
      {showGenerateDocumentationModal && (
        <LazyLoad>
          <GenerateDocumentation collectionUid={collection.uid} onClose={() => setShowGenerateDocumentationModal(false)} />
        </LazyLoad>
      )}
      {showCloneCollectionModalOpen && (
        <LazyLoad>
          <CloneCollection collectionUid={collection.uid} onClose={() => setShowCloneCollectionModalOpen(false)} />
        </LazyLoad>
      )}
      {showCreateMockServerModal && (
        <LazyLoad>
          <CreateMockServerModal
            defaultCollectionUid={collection.uid}
            onClose={() => setShowCreateMockServerModal(false)}
          />
        </LazyLoad>
      )}
      <div
        className={collectionRowClassName}
        ref={collectionRef}
        tabIndex={0}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onMouseDown={isDragDisabled ? startBlockedDragTracking : undefined}
        data-testid="sidebar-collection-row"
        data-selected={isSelected ? 'true' : undefined}
      >
        <div
          className="flex flex-grow items-center overflow-hidden"
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleRightClick}
        >
          <ActionIcon style={{ width: 16, minWidth: 16 }}>
            <IconChevronRight
              size={16}
              strokeWidth={2}
              className={`chevron-icon ${iconClassName}`}
              style={{ width: 16, minWidth: 16, color: 'rgb(160 160 160)' }}
              data-testid="collection-chevron"
              onClick={handleCollectionCollapse}
              onDoubleClick={handleCollectionDoubleClick}
            />
          </ActionIcon>
          <div className="ml-1 min-w-0" id="sidebar-collection-name" title={collection.name}>
            {collection.name}
          </div>
          <InvalidFilesBadge count={invalidItemCount} collectionUid={collection.uid} rowUid={collection.uid} />
          {isLoading ? <Spinner label="Loading collection" className="mx-1 ml-auto" /> : null}
        </div>
        {!isDragging && !isMultiSelected && (
          <div>
            <div className="pr-2">
              <MenuDropdown
                ref={menuDropdownRef}
                items={menuItems}
                placement="bottom-start"
                appendTo={dropdownContainerRef?.current || document.body}
                popperOptions={{ strategy: 'fixed', modifiers: [{ name: 'preventOverflow', options: { altAxis: true } }] }}
                data-testid="collection-actions"
                disabled={Boolean(mountingTooltip)}
              >
                <ActionIcon
                  className="collection-actions"
                  data-tooltip-id={mountingTooltip ? SIDEBAR_MOUNTING_TOOLTIP_ID : undefined}
                  data-tooltip-content={mountingTooltip || undefined}
                >
                  <IconDots size={18} />
                </ActionIcon>
              </MenuDropdown>
            </div>
          </div>
        )}
      </div>
      {children}
    </StyledWrapper>
  );
};

export default CollectionRow;
