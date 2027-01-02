import React, { useState, useRef, useEffect, useMemo } from 'react';
import range from 'lodash/range';
import classnames from 'classnames';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import {
  IconChevronRight,
  IconDots,
  IconFilePlus,
  IconFolderPlus,
  IconPlayerPlay,
  IconEdit,
  IconCopy,
  IconClipboard,
  IconCode,
  IconFolder,
  IconTrash,
  IconSettings,
  IconInfoCircle,
  IconTerminal2,
  IconAppWindow,
  IconEyeOff
} from '@tabler/icons';
import { useSelector, useDispatch, useStore } from 'react-redux';
import { addTab, focusTab, makeTabPermanent } from 'providers/ReduxStore/slices/tabs';
import { handleMultipleCollectionItemsDrop, sendRequest, showInFolder, pasteItem, saveRequest, cloneItem, mountCollection, revealItemInSidebar, reserveCopyName, runWithMountedCollections, dropItemsWithMountedCollections, dropPendingMountAction } from 'providers/ReduxStore/slices/collections/actions';
import { sanitizeName } from 'utils/common/regex';
import { formatIpcError } from 'utils/common/error';
import { toggleCollectionItem, expandItem, collapseItem, addResponseExample } from 'providers/ReduxStore/slices/collections';
import { uuid } from 'utils/common';
import { copyRequest, setFocusedSidebarPath, insertTaskIntoQueue } from 'providers/ReduxStore/slices/app';
import NewRequest from 'components/Sidebar/NewRequest';
import NewFolder from 'components/Sidebar/NewFolder';
import NewApp from 'components/Sidebar/NewApp';
import RenameCollectionItem from '../RenameCollectionItem';
import DeleteCollectionItems from '../DeleteCollectionItems';
import IgnoreCollectionItem from '../IgnoreCollectionItem';
import RunCollectionItem from '../RunCollectionItem';
import GenerateCodeItem from '../GenerateCodeItem';
import { isItemARequest, isItemAFolder } from 'utils/tabs';
import { doesRequestMatchSearchText, doesFolderHaveItemsMatchSearchText } from 'utils/collections/search';
import highlightSearchMatch from 'components/Sidebar/Collections/highlightSearchMatch';
import {
  getDefaultRequestPaneTab,
  getItemTypeLabel,
  findItemInCollectionByPathname
} from 'utils/collections';
import toast from 'react-hot-toast';
import StyledWrapper from './StyledWrapper';
import NetworkError from 'components/ResponsePane/NetworkError/index';
import CollectionItemInfo from '../CollectionItemInfo/index';
import CollectionItemIcon from '../CollectionItemIcon';
import InvalidFilesBadge from '../../InvalidFilesBadge';
import ExampleIcon from 'components/Icons/ExampleIcon';
import {
  getTabUidForItem as getTabUidForItemSelector,
  isTabForItemActive as isTabForItemActiveSelector
} from 'src/selectors/tab';
import { makeSelectInvalidItemCountForFolder, selectCollectionByUid, selectMountingTooltip } from 'src/selectors/collections';
import { SIDEBAR_MOUNTING_TOOLTIP_ID } from 'utils/common/constants';
import {
  canCollectionItemBeDropped,
  determineCollectionItemDrop,
  getInitialExampleName,
  findParentItemInCollection,
  getSortedDraggedItems,
  isCollectionItemCollapsed
} from 'utils/collections/index';
import { getRevealInFolderLabel } from 'utils/common/platform';
import CreateExampleModal from 'components/ResponseExample/CreateExampleModal';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';
import ActionIcon from 'ui/ActionIcon';
import ContextMenu from 'ui/ContextMenu';
import MenuDropdown from 'ui/MenuDropdown';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import useKeybinding from 'hooks/useKeybinding';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';
import useSidebarSelectionClick from 'hooks/useSidebarSelectionClick';
import { startBlockedDragTracking } from 'utils/dragBlockedCursor';
import { clearSidebarSelection } from 'providers/ReduxStore/slices/collections/index';

const CollectionItemRow = ({
  item,
  depth,
  collectionUid,
  collectionPathname,
  searchText,
  isSearchCollapsed,
  toggleSearchFolder,
  openBulkMenu,
  children,
  isItemMultiDragDisabled,
  multiDragCollections,
  multiDragItems: multiDragItemsForSelection
}) => {
  const { dropdownContainerRef } = useSidebarAccordion();
  const tabSelectorInput = useMemo(
    () => ({ itemUid: item.uid, itemPathname: item.pathname, collectionUid }),
    [item.uid, item.pathname, collectionUid]
  );
  const tabUidForItem = useSelector(useMemo(() => getTabUidForItemSelector(tabSelectorInput), [tabSelectorInput]));
  const isTabForItemActive = useSelector(
    useMemo(() => isTabForItemActiveSelector(tabSelectorInput), [tabSelectorInput])
  );
  const isTabForItemPresent = tabUidForItem !== null;

  const isSidebarDragging = useSelector((state) => state.app.isDragging);
  const store = useStore();
  const { hasCopiedItems } = useSelector((state) => state.app.clipboard);
  const selectedSidebarUids = useSelector((state) => state.collections.selectedSidebarUids);
  const mountingTooltip = useSelector((state) => selectMountingTooltip(state, collectionUid));
  const isSelected = selectedSidebarUids.includes(item.uid);
  const isMultiSelected = isSelected && selectedSidebarUids.length > 1;
  const handleSelectionClick = useSidebarSelectionClick({ uid: item.uid, searchText });
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const activeWorkspaceUid = useSelector((state) => state.workspaces.activeWorkspaceUid);
  const activeWorkspace = workspaces?.find((w) => w.uid === activeWorkspaceUid);
  const collectionSortOrder = useSelector((state) => state.collections.collectionSortOrder);
  const dispatch = useDispatch();

  const multiDragItems = isMultiSelected ? multiDragItemsForSelection : null;
  const isRedirectedToCollectionDrag = isMultiSelected && multiDragCollections?.length > 0;
  const isDragDisabled = isMultiSelected && isItemMultiDragDisabled && !isRedirectedToCollectionDrag;

  // We use a single ref for drag and drop.
  const ref = useRef(null);
  const [contextMenuPosition, setContextMenuPosition] = useState(null);

  const [renameItemModalOpen, setRenameItemModalOpen] = useState(false);
  const [deleteItemModalOpen, setDeleteItemModalOpen] = useState(false);
  const [ignoreItemModalOpen, setIgnoreItemModalOpen] = useState(false);
  const [createExampleModalOpen, setCreateExampleModalOpen] = useState(false);
  const [generateCodeItemModalOpen, setGenerateCodeItemModalOpen] = useState(false);
  const [newRequestModalOpen, setNewRequestModalOpen] = useState(false);
  const [newFolderModalOpen, setNewFolderModalOpen] = useState(false);
  const [newAppModalOpen, setNewAppModalOpen] = useState(false);
  const [runCollectionModalOpen, setRunCollectionModalOpen] = useState(false);
  const [itemInfoModalOpen, setItemInfoModalOpen] = useState(false);
  const examplesExpanded = !isCollectionItemCollapsed(item);
  const [isKeyboardFocused, setIsKeyboardFocused] = useState(false);
  const hasSearchText = searchText && searchText?.trim()?.length;
  const itemIsCollapsed = hasSearchText ? isSearchCollapsed : isCollectionItemCollapsed(item);
  const isFolder = isItemAFolder(item);
  const selectFolderInvalidItemCount = useMemo(makeSelectInvalidItemCountForFolder, []);
  const invalidItemCount = useSelector((state) =>
    isFolder ? selectFolderInvalidItemCount(state, collectionUid, item.items) : 0
  );

  const isCloneable = isFolder || isItemARequest(item) || item.type === 'app';

  // Check if request has examples (only for HTTP requests)
  const hasExamples = isItemARequest(item) && item.type === 'http-request' && item.examples && item.examples.length > 0;

  const getKeybindingDisplayText = useKeybindingDisplayText();

  // Sidebar shortcuts — only active when this sidebar item has keyboard focus
  useKeybinding('cloneItem', () => {
    runItemAction(handleCloneItem);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('copyItem', () => {
    runItemAction(handleCopyItem);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('pasteItem', () => {
    runItemAction(handlePasteItem);
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('renameItem', () => {
    runItemAction(() => setRenameItemModalOpen(true));
    return false;
  }, { enabled: isKeyboardFocused, deps: [isKeyboardFocused] });

  useKeybinding('newRequest', () => {
    if (!isFolder) return false;
    runItemAction(() => setNewRequestModalOpen(true));
    return false;
  }, { enabled: isKeyboardFocused && isFolder, deps: [isKeyboardFocused, isFolder] });

  const [dropType, setDropType] = useState(null); // 'above', 'inside' or 'below'

  const [{ isDragging }, drag, dragPreview] = useDrag({
    type: isRedirectedToCollectionDrag ? 'collection' : 'collection-item',
    item: () => (isRedirectedToCollectionDrag
      ? { ...selectCollectionByUid(store.getState(), collectionUid), wasSelected: true, multiSelectedItems: multiDragCollections }
      : {
          ...item,
          sourceCollectionUid: collectionUid,
          wasSelected: isSelected,
          ...(multiDragItems ? { multiSelectedItems: multiDragItems } : {})
        }),
    canDrag: !isDragDisabled,
    collect: (monitor) => ({
      isDragging: monitor.isDragging()
    }),
    options: {
      dropEffect: 'move'
    }
  });

  const resolveDropFromMonitor = (monitor) => {
    return determineCollectionItemDrop({
      item,
      hoverBoundingRect: ref.current?.getBoundingClientRect(),
      clientOffset: monitor.getClientOffset()
    });
  };

  const canItemBeDropped = ({ draggedItem, targetItem, dropType }) => {
    return canCollectionItemBeDropped({
      draggedItem,
      targetItem,
      dropType,
      collectionUid,
      collectionPathname
    });
  };

  const canAnyItemBeDropped = ({ draggedItem, targetItem, dropType }) => {
    const items = draggedItem.multiSelectedItems?.length > 0 ? draggedItem.multiSelectedItems : [draggedItem];
    return items.some((i) => canItemBeDropped({ draggedItem: i, targetItem, dropType }));
  };

  const [{ isOver, canDrop }, drop] = useDrop({
    accept: 'collection-item',
    hover: (draggedItem, monitor) => {
      const { uid: targetItemUid } = item;
      const { uid: draggedItemUid } = draggedItem;

      if (draggedItemUid === targetItemUid) return;

      const dropType = resolveDropFromMonitor(monitor);
      if (!dropType) {
        setDropType(null);
        return;
      }

      const _canItemBeDropped = canAnyItemBeDropped({ draggedItem, targetItem: item, dropType });

      setDropType(_canItemBeDropped ? dropType : null);
    },
    drop: async (draggedItem, monitor) => {
      const { uid: targetItemUid } = item;
      const { uid: draggedItemUid } = draggedItem;

      if (draggedItemUid === targetItemUid) return;

      const dropType = resolveDropFromMonitor(monitor);
      if (!dropType) return;

      if (!canAnyItemBeDropped({ draggedItem, targetItem: item, dropType })) return;

      const draggedItems = getSortedDraggedItems({
        draggedItem,
        allCollections: store.getState().collections.collections,
        workspaces,
        activeWorkspace,
        collectionSortOrder,
        searchText
      });

      if (hasSearchText) {
        dispatch(dropItemsWithMountedCollections({
          collectionUid,
          targetPathname: item.pathname,
          draggedItems,
          dropType,
          canDrop: (dragged, targetItem) => canItemBeDropped({ draggedItem: dragged, targetItem, dropType })
        }));
        if (draggedItem.wasSelected) {
          dispatch(clearSidebarSelection());
        }
        setDropType(null);
        return;
      }

      // Filter out items that can't be dropped on this target
      const validDraggedItems = draggedItems.filter((dragged) => {
        if (dragged.uid === targetItemUid) return false;
        return canItemBeDropped({ draggedItem: dragged, targetItem: item, dropType });
      });

      if (validDraggedItems.length > 0) {
        await dispatch(handleMultipleCollectionItemsDrop({
          targetItem: item,
          draggedItems: validDraggedItems,
          dropType,
          collectionUid
        }));
      }

      if (draggedItem.wasSelected) {
        dispatch(clearSidebarSelection());
      }

      setDropType(null);
    },
    canDrop: (draggedItem, monitor) => {
      if (draggedItem.uid === item.uid) return false;

      const dropType = resolveDropFromMonitor(monitor);
      if (!dropType) return false;

      return canAnyItemBeDropped({ draggedItem, targetItem: item, dropType });
    },
    collect: (monitor) => ({
      isOver: monitor.isOver(),
      canDrop: monitor.canDrop()
    })
  });

  drag(drop(ref));
  dragPreview(getEmptyImage(), { captureDraggingState: true });

  useEffect(() => {
    if (!isOver) {
      setDropType(null);
    }
  }, [isOver]);

  const iconClassName = classnames({
    'rotate-90': !itemIsCollapsed
  });

  const examplesIconClassName = classnames({
    'rotate-90': examplesExpanded
  });

  const itemRowClassName = classnames('flex collection-item-name relative items-center', {
    'item-focused-in-tab': isTabForItemActive,
    'item-hovered': isOver && canDrop,
    'drop-target': isOver && canDrop && dropType === 'inside',
    'drop-target-above': isOver && canDrop && dropType === 'above',
    'drop-target-below': isOver && canDrop && dropType === 'below',
    'item-keyboard-focused': isKeyboardFocused,
    'collection-item-selected': isSelected,
    'drag-disabled': isDragDisabled
  });

  const handleRun = async (targetItem = item) => {
    dispatch(sendRequest(targetItem, collectionUid)).catch((err) =>
      toast.custom((t) => <NetworkError onClose={() => toast.dismiss(t.id)} />, {
        duration: 5000
      })
    );
  };

  const openItem = () => {
    const isRequest = isItemARequest(item);
    const isApp = item.type === 'app';
    if (isRequest || isApp) {
      if (isTabForItemPresent) {
        dispatch(
          focusTab({
            uid: tabUidForItem || item.uid
          })
        );
        return;
      }
      dispatch(
        addTab({
          uid: item.uid,
          collectionUid: collectionUid,
          ...(isRequest ? { requestPaneTab: getDefaultRequestPaneTab(item) } : {}),
          type: item.type,
          pathname: item.pathname,
          name: item.name
        })
      );
    } else {
      dispatch(
        addTab({
          uid: item.uid,
          collectionUid: collectionUid,
          type: 'folder-settings',
          pathname: item.pathname,
          name: item.name
        })
      );
      if (item.collapsed) {
        dispatch(
          toggleCollectionItem({
            itemUid: item.uid,
            collectionUid: collectionUid
          })
        );
      }
    }
  };

  const revealMountedItem = () => {
    const collection = selectCollectionByUid(store.getState(), collectionUid);
    const mounted = collection && findItemInCollectionByPathname(collection, item.pathname);
    if (!mounted) return;
    dispatch(revealItemInSidebar({ collectionUid, itemUid: mounted.uid, expandTarget: isItemAFolder(item) }));
  };

  const handleClick = (event) => {
    if (handleSelectionClick(event)) return;
    if (event && event.detail != 1) return;
    openItem();
    const collection = selectCollectionByUid(store.getState(), collectionUid);
    if (collection && collection.mountStatus !== 'mounted' && collection.mountStatus !== 'mounting') {
      dispatch(mountCollection({
        collectionUid,
        collectionPathname: collection.pathname,
        brunoConfig: collection.brunoConfig,
        skipTabRestore: true,
        prioritizedPathname: item.pathname
      }))
        .then(revealMountedItem)
        .catch((error) => {
          console.error('Failed to mount collection', error);
          toast.error('Failed to mount collection');
        });
    }
  };

  const handleFolderCollapse = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (hasSearchText) {
      dropPendingMountAction();
      toggleSearchFolder(item.uid);
      return;
    }
    dispatch(
      toggleCollectionItem({
        itemUid: item.uid,
        collectionUid: collectionUid
      })
    );
  };

  // prevent the parent's double-click handler from firing
  const handleFolderDoubleClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const handleExamplesCollapse = (e) => {
    e.stopPropagation();
    e.preventDefault();
    dispatch((isCollectionItemCollapsed(item) ? expandItem : collapseItem)({ itemUid: item.uid, collectionUid }));
  };

  // prevent the parent's double-click handler from firing
  const handleExamplesDoubleClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };

  // Handle right-click context menu
  const handleContextMenu = (e) => {
    // The menu itself is rendered outside the row. A right-click on one of its items must not open the menu again.
    if (!e.currentTarget.contains(e.target)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (mountingTooltip) return;

    if (isMultiSelected) {
      openBulkMenu(e);
      return;
    }

    setContextMenuPosition({ x: e.clientX, y: e.clientY });
  };

  const indents = range(depth);

  const runItemAction = (action, requiresMount = true) => {
    if (!hasSearchText || !requiresMount) {
      dropPendingMountAction();
      action();
      return;
    }
    dispatch(runWithMountedCollections([collectionUid], ([collection]) => {
      const mountedItem = findItemInCollectionByPathname(collection, item.pathname);
      if (mountedItem) action(mountedItem);
    }, { skipTabRestore: true }));
  };

  // Build menu items for MenuDropdown
  const buildMenuItems = () => {
    const items = [];

    if (isFolder) {
      items.push(
        {
          id: 'new-request',
          leftSection: IconFilePlus,
          label: 'New Request',
          shortcut: getKeybindingDisplayText('newRequest'),
          onClick: () => setNewRequestModalOpen(true)
        },
        {
          id: 'new-folder',
          leftSection: IconFolderPlus,
          label: 'New Folder',
          onClick: () => setNewFolderModalOpen(true)
        },
        {
          id: 'new-app',
          leftSection: IconAppWindow,
          label: 'New App',
          onClick: () => setNewAppModalOpen(true)
        },
        {
          id: 'run',
          leftSection: IconPlayerPlay,
          label: 'Run',
          onClick: () => setRunCollectionModalOpen(true)
        }
      );
    }

    if (isCloneable) {
      items.push({
        id: 'clone',
        leftSection: IconCopy,
        label: 'Clone',
        shortcut: getKeybindingDisplayText('cloneItem'),
        onClick: handleCloneItem
      });
    }

    items.push({
      id: 'copy',
      leftSection: IconCopy,
      label: 'Copy',
      shortcut: getKeybindingDisplayText('copyItem'),
      onClick: handleCopyItem
    });

    if (isFolder && hasCopiedItems) {
      items.push({
        id: 'paste',
        leftSection: IconClipboard,
        label: 'Paste',
        shortcut: getKeybindingDisplayText('pasteItem'),
        onClick: handlePasteItem
      });
    }

    items.push(
      {
        id: 'rename',
        leftSection: IconEdit,
        label: 'Rename',
        shortcut: getKeybindingDisplayText('renameItem'),
        onClick: () => setRenameItemModalOpen(true)
      }
    );
    if (!isFolder && isItemARequest(item) && !(item.type === 'http-request' || item.type === 'graphql-request')) {
      items.push({
        id: 'run',
        leftSection: IconPlayerPlay,
        label: 'Run',
        onClick: handleRun
      });
    }

    if (!isFolder && (item.type === 'http-request' || item.type === 'graphql-request')) {
      items.push({
        id: 'generate-code',
        leftSection: IconCode,
        label: 'Generate Code',
        onClick: handleGenerateCode
      });
    }

    if (!isFolder && isItemARequest(item) && item.type === 'http-request') {
      items.push({
        id: 'create-example',
        leftSection: ExampleIcon,
        label: 'Create Example',
        onClick: () => setCreateExampleModalOpen(true)
      });
    }

    items.push(
      {
        id: 'show-in-folder',
        leftSection: IconFolder,
        label: getRevealInFolderLabel(),
        onClick: handleShowInFolder
      }
    );

    if (isFolder) {
      items.push({
        id: 'ignore',
        leftSection: IconEyeOff,
        label: 'Ignore',
        onClick: () => setIgnoreItemModalOpen(true)
      });
    }

    items.push({ id: 'separator-1', type: 'divider' });

    items.push({
      id: 'info',
      leftSection: IconInfoCircle,
      label: 'Info',
      onClick: () => setItemInfoModalOpen(true)
    });

    if (isFolder) {
      items.push(
        {
          id: 'settings',
          leftSection: IconSettings,
          label: 'Settings',
          onClick: viewFolderSettings
        },
        {
          id: 'open-terminal',
          leftSection: IconTerminal2,
          label: 'Open in Terminal',
          shortcut: getKeybindingDisplayText('openTerminal'),
          onClick: async () => {
            const folderCwd = item.pathname || collectionPathname;
            await openDevtoolsAndSwitchToTerminal(dispatch, folderCwd);
          }
        }
      );
    }

    items.push({
      id: 'delete',
      leftSection: IconTrash,
      label: 'Delete',
      className: 'delete-item',
      onClick: () => setDeleteItemModalOpen(true)
    });

    const menuItemIdsWithoutMount = ['show-in-folder', 'info'];
    return items.map((menuItem) => {
      if (!menuItem.onClick) return menuItem;
      return {
        ...menuItem,
        onClick: () => runItemAction(menuItem.onClick, !menuItemIdsWithoutMount.includes(menuItem.id))
      };
    });
  };

  const className = classnames('flex flex-col w-full', {
    'is-sidebar-dragging': isSidebarDragging
  });

  const handleDoubleClick = (event) => {
    dispatch(makeTabPermanent({ uid: tabUidForItem || item.uid }));
  };

  const handleShowInFolder = () => {
    dispatch(showInFolder(item.pathname)).catch((error) => {
      console.error('Error opening the folder', error);
      toast.error('Error opening the folder');
    });
  };

  const handleCreateExample = async (name, description = '') => {
    const exampleData = {
      name: name,
      description: description,
      status: 200,
      statusText: 'OK',
      headers: [],
      body: {
        type: 'text',
        content: ''
      }
    };

    // Calculate the index where the example will be saved
    const existingExamples = item.draft?.examples || item.examples || [];
    const exampleIndex = existingExamples.length;
    const exampleUid = uuid();

    dispatch(addResponseExample({
      itemUid: item.uid,
      collectionUid: collectionUid,
      example: {
        ...exampleData,
        uid: exampleUid
      }
    }));

    // Save the request
    await dispatch(saveRequest(item.uid, collectionUid, true));

    // Task middleware will track this and open the example in a new tab once the file is reloaded
    dispatch(insertTaskIntoQueue({
      uid: exampleUid,
      type: 'OPEN_EXAMPLE',
      collectionUid: collectionUid,
      itemUid: item.uid,
      exampleIndex: exampleIndex,
      // Freshly created examples start blank, so open the tab in edit mode.
      openInEditMode: true
    }));

    toast.success(`Example "${name}" created successfully`);
    setCreateExampleModalOpen(false);
  };

  const handleGenerateCode = (targetItem = item) => {
    if (
      (targetItem?.request?.url !== '')
      || (targetItem?.draft?.request?.url !== undefined && targetItem?.draft?.request?.url !== '')
    ) {
      setGenerateCodeItemModalOpen(true);
    } else {
      toast.error('URL is required');
    }
  };

  const viewFolderSettings = () => {
    if (isItemAFolder(item)) {
      if (isTabForItemPresent) {
        dispatch(focusTab({ uid: tabUidForItem || item.uid }));
        return;
      }
      dispatch(
        addTab({
          uid: item.uid,
          collectionUid,
          type: 'folder-settings',
          pathname: item.pathname
        })
      );
    }
  };

  const handleCopyItem = (targetItem = item) => {
    dispatch(copyRequest(targetItem));
    toast.success(`${getItemTypeLabel(targetItem)} copied`);
  };

  // One-click clone: display name takes the next free copy slot among siblings; the filesystem
  // name uniqueness is resolved silently by electron.
  const handleCloneItem = () => {
    if (!isCloneable) return;
    const collection = selectCollectionByUid(store.getState(), collectionUid);
    const parent = findParentItemInCollection(collection, item.uid) || collection;
    const copyName = dispatch(reserveCopyName(collectionUid, parent.pathname, item.name, parent.items));
    dispatch(cloneItem(copyName.name, sanitizeName(copyName.name), item.uid, collectionUid))
      .then((result) => {
        copyName.settle(result.pathname);
        toast.success(`${getItemTypeLabel(item)} cloned!`);
      })
      .catch((err) => {
        copyName.release();
        toast.error(formatIpcError(err) || `An error occurred while cloning the ${getItemTypeLabel(item).toLowerCase()}`);
      });
  };

  const handlePasteItem = () => {
    // Determine target folder: if item is a folder, paste into it; otherwise paste into parent folder
    let targetFolderUid = item.uid;
    if (!isFolder) {
      const collection = selectCollectionByUid(store.getState(), collectionUid);
      const parentFolder = findParentItemInCollection(collection, item.uid);
      targetFolderUid = parentFolder ? parentFolder.uid : null;
    }

    dispatch(pasteItem(collectionUid, targetFolderUid))
      .then(() => {
        toast.success('Item pasted successfully');
      })
      .catch((err) => {
        toast.error(formatIpcError(err) || 'An error occurred while pasting the item');
      });
  };

  const handleFocus = () => {
    setIsKeyboardFocused(true);
    // For folders, set the folder path; for requests, set empty string (no terminal)
    dispatch(setFocusedSidebarPath(isFolder ? item.pathname : ''));
  };

  const handleBlur = () => {
    setIsKeyboardFocused(false);
    dispatch(setFocusedSidebarPath(null));
  };

  if (searchText && searchText.length) {
    if (isItemARequest(item)) {
      if (!doesRequestMatchSearchText(item, searchText)) {
        return null;
      }
    } else {
      if (!doesFolderHaveItemsMatchSearchText(item, searchText)) {
        return null;
      }
    }
  }

  return (
    <StyledWrapper className={className}>
      {renameItemModalOpen && (
        <RenameCollectionItem item={item} collectionUid={collectionUid} onClose={() => setRenameItemModalOpen(false)} />
      )}
      {deleteItemModalOpen && (
        <DeleteCollectionItems
          entries={[{ type: isItemAFolder(item) ? 'folder' : 'request', item, uid: item.uid, collectionUid }]}
          onClose={() => setDeleteItemModalOpen(false)}
        />
      )}
      {ignoreItemModalOpen && (
        <IgnoreCollectionItem item={item} collectionUid={collectionUid} onClose={() => setIgnoreItemModalOpen(false)} />
      )}
      {newRequestModalOpen && (
        <NewRequest item={item} collectionUid={collectionUid} onClose={() => setNewRequestModalOpen(false)} />
      )}
      {newFolderModalOpen && (
        <NewFolder item={item} collectionUid={collectionUid} onClose={() => setNewFolderModalOpen(false)} />
      )}
      {newAppModalOpen && (
        <NewApp item={item} collectionUid={collectionUid} onClose={() => setNewAppModalOpen(false)} />
      )}
      {runCollectionModalOpen && (
        <RunCollectionItem collectionUid={collectionUid} item={item} onClose={() => setRunCollectionModalOpen(false)} />
      )}
      {generateCodeItemModalOpen && (
        <GenerateCodeItem collectionUid={collectionUid} item={item} onClose={() => setGenerateCodeItemModalOpen(false)} />
      )}
      {itemInfoModalOpen && (
        <CollectionItemInfo item={item} onClose={() => setItemInfoModalOpen(false)} />
      )}
      <CreateExampleModal
        isOpen={createExampleModalOpen}
        onClose={() => setCreateExampleModalOpen(false)}
        onSave={handleCreateExample}
        title="Create Response Example"
        initialName={getInitialExampleName(item)}
      />
      <div
        className={itemRowClassName}
        ref={ref}
        tabIndex={0}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onMouseDown={isDragDisabled ? startBlockedDragTracking : undefined}
        onContextMenu={handleContextMenu}
        data-testid="sidebar-collection-item-row"
        data-selected={isSelected ? 'true' : undefined}
      >
        <div className="flex items-center h-full w-full">
          {indents && indents.length
            ? indents.map((i) => (
                <div
                  onClick={handleClick}
                  onDoubleClick={handleDoubleClick}
                  className="indent-block"
                  key={i}
                  style={{ width: 16, minWidth: 16, height: '100%' }}
                >
                &nbsp;{/* Indent */}
                </div>
              ))
            : null}
          <div
            className="flex flex-grow items-center h-full overflow-hidden"
            style={{ paddingLeft: 8 }}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          >

            {isFolder ? (
              <ActionIcon style={{ width: 16, minWidth: 16 }}>
                <IconChevronRight
                  size={16}
                  strokeWidth={2}
                  className={iconClassName}
                  style={{ color: 'rgb(160 160 160)' }}
                  onClick={handleFolderCollapse}
                  onDoubleClick={handleFolderDoubleClick}
                  data-testid="folder-chevron"
                />
              </ActionIcon>
            ) : hasExamples && !hasSearchText ? (
              <ActionIcon style={{ width: 16, minWidth: 16 }}>
                <IconChevronRight
                  size={16}
                  strokeWidth={2}
                  className={examplesIconClassName}
                  style={{ color: 'rgb(160 160 160)' }}
                  onClick={handleExamplesCollapse}
                  onDoubleClick={handleExamplesDoubleClick}
                  data-testid="request-item-chevron"
                />
              </ActionIcon>
            ) : null}

            <div className="ml-1 flex w-full h-full items-center overflow-hidden">
              <CollectionItemIcon item={item} />
              <span className="item-name" title={item.name}>
                {isFolder ? item.name : highlightSearchMatch(item.name, searchText)}
              </span>
              <InvalidFilesBadge count={invalidItemCount} collectionUid={collectionUid} rowUid={item.uid} />
            </div>
          </div>
          {!isDragging && !isMultiSelected && (
            <div className="pr-2 collection-actions">
              <MenuDropdown
                items={buildMenuItems()}
                placement="bottom-start"
                data-testid="collection-item-menu"
                popperOptions={{ strategy: 'fixed', modifiers: [{ name: 'preventOverflow', options: { altAxis: true } }] }}
                appendTo={dropdownContainerRef?.current || document.body}
                disabled={Boolean(mountingTooltip)}
              >
                <ActionIcon
                  className="menu-icon"
                  data-tooltip-id={mountingTooltip ? SIDEBAR_MOUNTING_TOOLTIP_ID : undefined}
                  data-tooltip-content={mountingTooltip || undefined}
                >
                  <IconDots size={18} className="collection-item-menu-icon" />
                </ActionIcon>
              </MenuDropdown>
            </div>
          )}
        </div>
        {contextMenuPosition && (
          <ContextMenu
            visible
            position={contextMenuPosition}
            items={buildMenuItems()}
            onClose={() => setContextMenuPosition(null)}
            placement="bottom-start"
            offset={[0, 0]}
            appendTo={dropdownContainerRef?.current || document.body}
            popperOptions={{ strategy: 'fixed', modifiers: [{ name: 'preventOverflow', options: { altAxis: true } }] }}
            data-testid="collection-item-menu"
          />
        )}
      </div>

      {children}
    </StyledWrapper>
  );
};

export default React.memo(CollectionItemRow);
