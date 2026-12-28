import React, { useMemo, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { createSelector } from '@reduxjs/toolkit';
import MenuDropdown from 'ui/MenuDropdown';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import { cursorAnchorStyle } from 'utils/common/cursorAnchor';
import { IconX, IconFoldDown, IconFoldUp, IconTrash } from '@tabler/icons';
import { collapseCollection, collapseItem, expandCollection, expandItem, clearSidebarSelection } from 'providers/ReduxStore/slices/collections';
import toast from 'react-hot-toast';
import { getBulkActionsSelection, isSelectionEntryCollapsed } from 'utils/collections/index';
import { mountCollection, runWithMountedCollections, dropPendingMountAction } from 'providers/ReduxStore/slices/collections/actions';

const selectBulkActionsSelection = createSelector(
  [
    (state) => state.collections.collections,
    (state) => state.workspaces.workspaces,
    (state) => state.collections.selectedSidebarUids
  ],
  (collections, workspaces, selectedUids) =>
    getBulkActionsSelection({ collections, workspaces, selectedUids })
);
const BulkActionsDropdown = ({ visible, onClose, position, onRequestRemoveCollections, onRequestDeleteItems, searchResultCollections, isSearchEntryCollapsed, setSearchEntriesCollapsed }) => {
  const dispatch = useDispatch();
  const { dropdownContainerRef } = useSidebarAccordion();
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const selectedUids = useSelector((state) => state.collections.selectedSidebarUids);
  const storeSelection = useSelector(selectBulkActionsSelection);
  const searchSelection = useMemo(
    () => searchResultCollections && getBulkActionsSelection({ collections: searchResultCollections, workspaces, selectedUids }),
    [searchResultCollections, workspaces, selectedUids]
  );

  const {
    effectiveSelection,
    isPureCollectionSelection,
    canDelete,
    collapsibleEntries,
    canCollapse,
    allCollapsed: isSelectionCollapsed
  } = searchSelection || storeSelection;
  const searchCollapsibleEntries = searchResultCollections && collapsibleEntries.filter((entry) => entry.type !== 'request');
  const canCollapseSelection = searchCollapsibleEntries ? searchCollapsibleEntries.length > 0 : canCollapse;
  const allCollapsed = searchCollapsibleEntries
    ? searchCollapsibleEntries.length > 0 && searchCollapsibleEntries.every(isSearchEntryCollapsed)
    : isSelectionCollapsed;

  const runWithMountedSelection = useCallback((action) => {
    if (!searchResultCollections) {
      dropPendingMountAction();
      action(effectiveSelection);
      return;
    }
    const collectionUids = [...new Set(effectiveSelection.map((entry) => entry.collectionUid))];
    dispatch(runWithMountedCollections(collectionUids, (mountedCollections) => {
      action(getBulkActionsSelection({ collections: mountedCollections, workspaces, selectedUids }).effectiveSelection);
    }, { skipTabRestore: true }));
  }, [searchResultCollections, effectiveSelection, dispatch, workspaces, selectedUids]);

  const clearAndClose = useCallback(() => {
    dispatch(clearSidebarSelection());
    onClose();
  }, [dispatch, onClose]);

  const closeCollections = useCallback((list) => {
    onRequestRemoveCollections(list.map((entry) => entry.uid));
    onClose();
  }, [onRequestRemoveCollections, onClose]);

  /**
   * Toggles the collapse/expand state for a given list of entries (collections, folders, or requests).
   * It ensures that any collections which are about to be expanded are first mounted in the Redux store.
   *
   * @param {Array} entries - The list of entries to toggle. Can be wrapper objects (for selected items) or raw collection objects (for unselected collections).
   * @param {boolean} isTargetCollapsed - The target state: true to collapse, false to expand.
   */
  const toggleCollections = useCallback(async (entries, isTargetCollapsed) => {
    dropPendingMountAction();
    if (searchResultCollections) {
      setSearchEntriesCollapsed(entries, isTargetCollapsed);
      clearAndClose();
      return;
    }
    try {
      if (!isTargetCollapsed) {
        const collectionsToMount = entries.filter((entry) => {
          return entry.type === 'collection' && entry.collection.mountStatus !== 'mounted' && entry.collection.mountStatus !== 'mounting';
        });

        await Promise.all(
          collectionsToMount.map((entry) => {
            return dispatch(mountCollection({
              collectionUid: entry.collection.uid,
              collectionPathname: entry.collection.pathname,
              brunoConfig: entry.collection.brunoConfig
            }));
          })
        );
      }

      entries.forEach((entry) => {
        if (isSelectionEntryCollapsed(entry) === isTargetCollapsed) return;

        if (entry.type === 'collection') {
          dispatch(isTargetCollapsed ? collapseCollection(entry.uid) : expandCollection(entry.uid));
        } else {
          dispatch(
            isTargetCollapsed
              ? collapseItem({ collectionUid: entry.collectionUid, itemUid: entry.uid })
              : expandItem({ collectionUid: entry.collectionUid, itemUid: entry.uid })
          );
        }
      });
      clearAndClose();
    } catch (err) {
      toast.error('An error occurred while toggling collections');
    }
  }, [dispatch, clearAndClose, searchResultCollections, setSearchEntriesCollapsed]);

  const getCollapseDisplay = (isCollapsed, suffix = '') => {
    const action = isCollapsed ? 'Expand' : 'Collapse';
    return {
      Icon: isCollapsed ? IconFoldUp : IconFoldDown,
      label: `${action}${suffix ? ` ${suffix}` : ''}`
    };
  };

  const { Icon: CollapseIcon, label: collapseLabel } = getCollapseDisplay(allCollapsed, 'Selected');

  const menuItems = useMemo(() => {
    if (isPureCollectionSelection) {
      const items = [
        {
          id: 'remove',
          label: 'Remove Selected',
          leftSection: IconX,
          onClick: () => {
            dropPendingMountAction();
            closeCollections(effectiveSelection);
          }
        },
        {
          id: 'collapse',
          label: collapseLabel,
          leftSection: CollapseIcon,
          onClick: () => toggleCollections(collapsibleEntries, !allCollapsed)
        }
      ];

      return items;
    }

    const items = [];
    if (canCollapseSelection) {
      items.push({
        id: 'collapse',
        label: collapseLabel,
        leftSection: CollapseIcon,
        onClick: () => toggleCollections(collapsibleEntries, !allCollapsed)
      });
    }
    if (canDelete) {
      items.push({
        id: 'delete',
        label: 'Delete',
        leftSection: IconTrash,
        className: 'delete-item',
        onClick: () => runWithMountedSelection((selection) => {
          onRequestDeleteItems(selection);
          onClose();
        })
      });
    }

    return items;
  }, [
    isPureCollectionSelection,
    canCollapseSelection,
    canDelete,
    collapseLabel,
    CollapseIcon,
    closeCollections,
    effectiveSelection,
    runWithMountedSelection,
    toggleCollections,
    collapsibleEntries,
    allCollapsed,
    onRequestDeleteItems,
    onClose
  ]);

  return (
    <MenuDropdown
      items={menuItems}
      placement="right-start"
      opened={visible}
      onChange={(isOpen) => !isOpen && onClose()}
      appendTo={document.body}
      scrollLockRef={dropdownContainerRef}
    >
      <div style={cursorAnchorStyle(position)} />
    </MenuDropdown>
  );
};

export default BulkActionsDropdown;
