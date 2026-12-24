import React, { useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Virtuoso } from 'react-virtuoso';
import StyledWrapper from './StyledWrapper';
import CreateOrOpenCollection from './CreateOrOpenCollection';
import CollectionSearch from './CollectionSearch/index';
import InlineCollectionCreator from './InlineCollectionCreator';
import SidebarRow from './SidebarRow';
import { clearSidebarSelection } from 'providers/ReduxStore/slices/collections';
import { buildSidebarEntries, getSelectionInfo } from 'utils/collections/index';
import { flattenSidebarTree } from 'utils/collections/flattenSidebarTree';
import { CollectionItemDragPreview } from './Collection/CollectionItem/CollectionItemDragPreview';
import useBulkActionsMenu from 'hooks/useBulkActionsMenu';
import useCollectionsSearch from 'hooks/useCollectionsSearch';
import { SIDEBAR_ROW_HEIGHT, SIDEBAR_MOUNTING_TOOLTIP_ID } from 'utils/common/constants';
import ToolHint from 'components/ToolHint';
import useSidebarAutoReveal from 'hooks/useSidebarAutoReveal';
import BulkActionsMenu from 'components/Sidebar/Collections/BulkActionsMenu';
import { selectCollections, selectCollectionSortOrder, selectSelectedSidebarUids } from 'src/selectors/collections';

const Collections = ({ showSearch, isCreatingCollection, onCreateClick, onDismissCreate, onOpenAdvancedCreate }) => {
  const [searchText, setSearchText] = useState('');
  const [searchCollapsedCollectionUids, setSearchCollapsedCollectionUids] = useState(() => new Set());
  const [searchCollapsedFolderUids, setSearchCollapsedFolderUids] = useState(() => new Set());
  const collections = useSelector(selectCollections);
  const collectionSortOrder = useSelector(selectCollectionSortOrder);
  const selectedSidebarUids = useSelector(selectSelectedSidebarUids);
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const activeWorkspaceUid = useSelector((state) => state.workspaces.activeWorkspaceUid);
  const dispatch = useDispatch();
  const virtuosoRef = useRef(null);
  const scrollerRef = useRef(null);

  const { openBulkMenu, menuProps } = useBulkActionsMenu();

  const activeWorkspace = workspaces.find((w) => w.uid === activeWorkspaceUid) || workspaces.find((w) => w.type === 'default');

  // Build the sidebar list in workspace.yml order. Each entry is either a fully
  // loaded collection (rendered via <Collection />) or, for non-default workspaces,
  // a "ghost" git-backed entry whose local folder is missing (rendered via
  // <GitRemoteCollectionRow /> so the user can click to clone it).
  const sidebarEntries = useMemo(
    () => buildSidebarEntries({ collections, workspaces, activeWorkspace, collectionSortOrder }),
    [activeWorkspace, collections, workspaces, collectionSortOrder]
  );

  const {
    query: debouncedSearchText,
    itemsByRoot,
    indexing: searchIndexing,
    matchCount: searchMatchCount,
    setSearchContext,
    setQuery,
    onRangeChanged
  } = useCollectionsSearch({ sidebarEntries });

  const handleSearchTextChange = (text) => {
    setSearchCollapsedCollectionUids((collapsed) => (collapsed.size ? new Set() : collapsed));
    setSearchCollapsedFolderUids((collapsed) => (collapsed.size ? new Set() : collapsed));
    setSearchText(text);
    setQuery(text);
  };

  const toggleSearchCollection = useCallback((uid) => {
    setSearchCollapsedCollectionUids((collapsed) => {
      const next = new Set(collapsed);
      next.has(uid) ? next.delete(uid) : next.add(uid);
      return next;
    });
  }, []);

  const toggleSearchFolder = useCallback((uid) => {
    setSearchCollapsedFolderUids((collapsed) => {
      const next = new Set(collapsed);
      next.has(uid) ? next.delete(uid) : next.add(uid);
      return next;
    });
  }, []);

  const isSearchEntryCollapsed = useCallback((entry) =>
    (entry.type === 'collection' ? searchCollapsedCollectionUids : searchCollapsedFolderUids).has(entry.uid),
  [searchCollapsedCollectionUids, searchCollapsedFolderUids]);

  const setSearchEntriesCollapsed = useCallback((entries, isCollapsed) => {
    const updateCollapsedUids = (type) => (collapsed) => {
      const next = new Set(collapsed);
      entries.filter((entry) => entry.type === type).forEach((entry) => (isCollapsed ? next.add(entry.uid) : next.delete(entry.uid)));
      return next;
    };
    setSearchCollapsedCollectionUids(updateCollapsedUids('collection'));
    setSearchCollapsedFolderUids(updateCollapsedUids('folder'));
  }, []);

  const renderedSidebarEntries = useMemo(
    () => sidebarEntries.map((entry) => {
      /* A collection turns 'mounted' before the watcher has delivered its items, and isLoading stays
         unset until the first loading-state event. Keep showing the search index's items until
         isLoading is explicitly false, since switching early empties the list. */
      const isReady = entry.collection?.mountStatus === 'mounted' && entry.collection.isLoading === false;
      if (entry.kind !== 'loaded' || isReady) return entry;
      const items = itemsByRoot.get(entry.collection.pathname);
      if (items === undefined) return entry;
      return { ...entry, collection: { ...entry.collection, items } };
    }),
    [sidebarEntries, itemsByRoot]
  );

  const searchResultCollections = useMemo(
    () => debouncedSearchText
      ? renderedSidebarEntries.filter((entry) => entry.kind === 'loaded').map((entry) => entry.collection)
      : null,
    [debouncedSearchText, renderedSidebarEntries]
  );

  // Flatten the tree into ordered rows. itemsByUid / collectionsByUid resolve a row's live object.
  const { rows, itemsByUid, collectionsByUid, rowIndexByItemUid, rowIndexByCollectionUid } = useMemo(
    () => flattenSidebarTree(renderedSidebarEntries, {
      searchText: debouncedSearchText,
      searchCollapsedCollectionUids,
      searchCollapsedFolderUids
    }),
    [renderedSidebarEntries, debouncedSearchText, searchCollapsedCollectionUids, searchCollapsedFolderUids]
  );
  // Syncs the rows into the search store, which lives outside React, before paint so the scroll range
  // it searches never lags the rendered list. Doing this in the useMemo above would be a render-time side effect.
  useLayoutEffect(() => {
    setSearchContext({ rows });
  }, [rows, setSearchContext]);

  // Ghost rows carry only path/name. GitRemoteCollectionRow needs the full entry (for `remote`).
  const ghostsByPath = useMemo(() => {
    const map = new Map();
    for (const entry of sidebarEntries) {
      if (entry.kind === 'ghost' && entry.entry?.path) map.set(entry.entry.path, entry.entry);
    }
    return map;
  }, [sidebarEntries]);

  // Multi-select drag context, computed once for the whole list and threaded to rows via SidebarRow.
  const selectionInfo = useMemo(
    () => (selectedSidebarUids.length > 1 ? getSelectionInfo({ collections: searchResultCollections || collections, selectedUids: selectedSidebarUids }) : null),
    [collections, searchResultCollections, selectedSidebarUids]
  );

  // A collection can't be dragged together with folders/requests/apps from inside it.
  const hasMixedCollectionSelection = Boolean(
    selectionInfo?.hasCollection
    && (selectionInfo.hasFolder || selectionInfo.hasRequest || selectionInfo.hasApp)
  );

  // Whether a selected collection row can be dragged as part of the multi-selection.
  const isCollectionMultiDragDisabled = !!selectionInfo && (selectionInfo.hasExample || hasMixedCollectionSelection);

  // Whether a selected folder/request/app row can be dragged as part of the multi-selection.
  const isItemMultiDragDisabled = !!selectionInfo && (selectionInfo.hasExample || selectionInfo.hasCollection);

  const multiDragCollections = useMemo(() => {
    if (!selectionInfo || selectionInfo.hasFolder || selectionInfo.hasRequest || selectionInfo.hasApp || selectionInfo.hasExample) return null;
    return selectionInfo.effectiveSelection.filter((entry) => entry.type === 'collection').map((entry) => entry.collection);
  }, [selectionInfo]);

  const multiDragItems = useMemo(() => {
    if (!selectionInfo || selectionInfo.hasCollection || selectionInfo.hasExample) return null;
    return selectionInfo.effectiveSelection.map((entry) => ({ ...entry.item, sourceCollectionUid: entry.collectionUid }));
  }, [selectionInfo]);

  useSidebarAutoReveal({ rowIndexByItemUid, rowIndexByCollectionUid, sidebarEntries, virtuosoRef, scrollerRef });

  // Clear multi-selection only when clicking the bare scroller background.
  // The `contains` guard ignores events propagated from portaled menus/modals in <body>.
  // The `[data-sidebar-row]` check covers all row types and inline menus/modals rendered within a row.
  const handleContainerClick = (e) => {
    if (!e.currentTarget.contains(e.target)) return;
    if (e.target.closest('[data-sidebar-row]')) return;
    dispatch(clearSidebarSelection());
  };

  if (!sidebarEntries.length) {
    return (
      <StyledWrapper data-testid="collections">
        {isCreatingCollection && (
          <InlineCollectionCreator
            onComplete={onDismissCreate}
            onCancel={onDismissCreate}
            onOpenAdvanced={onOpenAdvancedCreate}
          />
        )}
        {!isCreatingCollection && <CreateOrOpenCollection onCreateClick={onCreateClick} />}
      </StyledWrapper>
    );
  }

  return (
    <StyledWrapper data-testid="collections">
      {showSearch && (
        <CollectionSearch
          searchText={searchText}
          setSearchText={handleSearchTextChange}
          indexing={searchIndexing}
          matchCount={searchMatchCount}
        />
      )}

      {isCreatingCollection && (
        <InlineCollectionCreator
          onComplete={onDismissCreate}
          onCancel={onDismissCreate}
          onOpenAdvanced={onOpenAdvancedCreate}
        />
      )}

      <div
        className="collections-list flex flex-col flex-1 overflow-hidden"
        onClick={handleContainerClick}
      >
        <Virtuoso
          ref={virtuosoRef}
          scrollerRef={(el) => { scrollerRef.current = el; }}
          data-testid="sidebar-collections-scroller"
          style={{ height: '100%' }}
          data={rows}
          rangeChanged={onRangeChanged}
          computeItemKey={(_, row) => row.id}
          defaultItemHeight={SIDEBAR_ROW_HEIGHT}
          increaseViewportBy={{ top: 400, bottom: 600 }}
          itemContent={(_, row) => (
            <SidebarRow
              row={row}
              searchText={debouncedSearchText}
              searchCollapsedCollectionUids={searchCollapsedCollectionUids}
              toggleSearchCollection={toggleSearchCollection}
              searchCollapsedFolderUids={searchCollapsedFolderUids}
              toggleSearchFolder={toggleSearchFolder}
              openBulkMenu={openBulkMenu}
              itemsByUid={itemsByUid}
              collectionsByUid={collectionsByUid}
              ghostsByPath={ghostsByPath}
              isCollectionMultiDragDisabled={isCollectionMultiDragDisabled}
              isItemMultiDragDisabled={isItemMultiDragDisabled}
              multiDragCollections={multiDragCollections}
              multiDragItems={multiDragItems}
            />
          )}
        />
      </div>
      <CollectionItemDragPreview />
      <ToolHint tooltipId={SIDEBAR_MOUNTING_TOOLTIP_ID} place="bottom" positionStrategy="fixed" />
      <BulkActionsMenu
        menuProps={menuProps}
        searchResultCollections={searchResultCollections}
        isSearchEntryCollapsed={isSearchEntryCollapsed}
        setSearchEntriesCollapsed={setSearchEntriesCollapsed}
      />
    </StyledWrapper>
  );
};

export default Collections;
