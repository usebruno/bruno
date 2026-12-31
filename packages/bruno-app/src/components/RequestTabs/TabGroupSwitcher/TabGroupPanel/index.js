import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import classnames from 'classnames';
import { IconApi, IconAppWindow, IconBox, IconCategory, IconChevronRight, IconFileCode, IconSearch, IconStack2, IconX } from '@tabler/icons';
import { focusTab, setTabBarView } from 'providers/ReduxStore/slices/tabs';
import { useTheme } from 'providers/Theme';
import { findItemInCollection, findItemInCollectionByPathname, hasExampleChanges, hasRequestChanges } from 'utils/collections';
import { findApiSpecByPathname, hasUnsavedApiSpecChanges } from 'utils/api-specs';
import { hasUnsavedMockResponseChanges } from 'utils/mock-server/mock-responses/editor';
import { getMethodLabelColor, getTabLabel, getTabLabelTitle } from 'utils/tabs/tabLabel';
import { getCollectionGroups, getSearchTerms, matchesSearchTerms, pickTabToFocusInGroup } from 'utils/tabs/groups';
import { TAB_BAR_VIEW } from 'utils/tabs/visible';
import { selectActiveWorkspace, selectCollections } from 'src/selectors/collections';
import { selectActiveTabUid, selectTabBarView, selectTabs } from 'src/selectors/tab';
import DraftTabIcon from '../../RequestTab/DraftTabIcon';
import SpecialTabIcon from '../../RequestTab/SpecialTabIcon';
import StyledWrapper from './StyledWrapper';

export const MAX_SEARCH_RESULTS = 50;
export const PANEL_SECTION = {
  BY_COLLECTION: 'byCollection',
  OPEN_TABS: 'openTabs'
};

const FILE_ITEM_TYPES = ['js', 'json'];
const GLOBAL_ENVIRONMENT_TAB_TYPES = ['global-environment-settings', 'workspaceEnvironments'];

const countLabel = (count) => `${count} ${count === 1 ? 'tab' : 'tabs'}`;

const getItemUidOfTab = (tab) => {
  if (tab.type === 'response-example') {
    return tab.itemUid;
  }
  return tab.type === 'folder-settings' ? tab.folderUid || tab.uid : tab.uid;
};

const findItemOfTab = (collection, tab) => {
  if (!collection) {
    return null;
  }
  return findItemInCollection(collection, getItemUidOfTab(tab))
    || (tab.pathname ? findItemInCollectionByPathname(collection, tab.pathname) : null);
};

const hasUnsavedChanges = (tab, { item, collection, globalEnvironmentDraft, apiSpecs, mockResponseEditors }) => {
  if (tab.type === 'collection-settings') return Boolean(collection?.draft);
  if (tab.type === 'environment-settings') return Boolean(collection?.environmentsDraft);
  if (GLOBAL_ENVIRONMENT_TAB_TYPES.includes(tab.type)) return Boolean(globalEnvironmentDraft);
  if (tab.type === 'folder-settings') return Boolean(item?.draft);
  if (tab.type === 'response-example') return hasExampleChanges(item, tab.uid);
  if (tab.type === 'api-spec') return hasUnsavedApiSpecChanges(findApiSpecByPathname(apiSpecs, tab.apiSpecPathname));
  if (tab.type === 'mock-response') return hasUnsavedMockResponseChanges(mockResponseEditors[tab.uid], tab.uid);
  return hasRequestChanges(item);
};

const buildTabEntry = (tab, { collection, ownerName, globalEnvironmentDraft, apiSpecs, mockResponseEditors }) => {
  const item = findItemOfTab(collection, tab);
  const example = tab.type === 'response-example' ? item?.examples?.find((candidate) => candidate.uid === tab.uid) : null;
  const label = getTabLabel(tab, { item, folder: item, example, ownerName });
  return {
    tab,
    item,
    label,
    ownerName,
    showsOwnerName: !label.secondary && Boolean(ownerName) && ownerName !== label.primary,
    hasUnsavedChanges: hasUnsavedChanges(tab, { item, collection, globalEnvironmentDraft, apiSpecs, mockResponseEditors })
  };
};

const SectionHeading = ({ label, count, isFolded, onToggle, testId }) => (
  <button type="button" className="tab-groups-heading tab-groups-heading-toggle" aria-expanded={!isFolded} onClick={onToggle} data-testid={testId}>
    <span>{label}</span>
    {count !== undefined && <span className="heading-count">{count}</span>}
    <IconChevronRight size={12} strokeWidth={2} className={classnames('chevron', { expanded: !isFolded })} />
  </button>
);

const GroupRow = ({ icon, name, count, isActive, closeLabel, onPick, onCloseTabs, testId, groupKind }) => (
  <div className={classnames('tab-group-row', { active: isActive })} onClick={onPick} data-testid={testId} data-group-kind={groupKind}>
    <span className="tab-group-icon">{icon}</span>
    <span className="tab-group-text">
      <span className="tab-group-name" title={name}>{name}</span>
      <span className="tab-group-count" data-testid={`${testId}-count`}>{countLabel(count)}</span>
    </span>
    {count > 0 && (
      <button
        type="button"
        className="tab-group-close"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={(event) => {
          event.stopPropagation();
          onCloseTabs();
        }}
        data-testid={`${testId}-close`}
      >
        <IconX size={14} strokeWidth={1.5} />
      </button>
    )}
  </div>
);

const OpenTabIcon = ({ entry, methodColor }) => {
  const { tab, item, label } = entry;
  if (label.method) {
    return <span className="open-tab-method" style={{ color: methodColor }}>{label.method}</span>;
  }
  if (item?.type === 'app') {
    return <span className="tab-group-icon open-tab-icon"><IconAppWindow size={16} strokeWidth={1.5} /></span>;
  }
  if (FILE_ITEM_TYPES.includes(tab.type)) {
    return <span className="tab-group-icon open-tab-icon"><IconFileCode size={16} strokeWidth={1.5} /></span>;
  }
  return (
    <span className="tab-group-icon open-tab-icon">
      <SpecialTabIcon type={tab.type} size={16} className="flex-shrink-0" fallback={<IconApi size={16} strokeWidth={1.5} />} />
    </span>
  );
};

const OpenTabRow = ({ entry, isHighlighted, methodColor, onPick, onCloseTab }) => {
  const { tab, label, ownerName, showsOwnerName, hasUnsavedChanges: hasChanges } = entry;
  return (
    <div
      className={classnames('open-tab-row', { highlighted: isHighlighted })}
      onClick={onPick}
      data-testid="tab-groups-open-tab"
      data-tab-type={tab.type}
    >
      <OpenTabIcon entry={entry} methodColor={methodColor} />
      <span className="open-tab-name" title={getTabLabelTitle(label)}>
        {label.primary}
        {label.secondary && <span className="open-tab-name-context">{label.secondary}</span>}
        {showsOwnerName && <span className="open-tab-name-context">{ownerName}</span>}
      </span>
      {hasChanges && (
        <span className="open-tab-draft" aria-label="Unsaved changes" title="Unsaved changes" data-testid="tab-groups-open-tab-draft">
          <DraftTabIcon />
        </span>
      )}
      <button
        type="button"
        className="open-tab-close"
        aria-label="Close tab"
        title="Close tab"
        onClick={(event) => {
          event.stopPropagation();
          onCloseTab();
        }}
        data-testid="tab-groups-open-tab-close"
      >
        <IconX size={14} strokeWidth={1.5} />
      </button>
    </div>
  );
};

const TabGroupPanel = ({ onClose, onCloseTabs, foldedSections, onToggleSection }) => {
  const dispatch = useDispatch();
  const { theme } = useTheme();
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const searchInputRef = useRef(null);
  const searchResultsRef = useRef(null);
  const tabs = useSelector(selectTabs);
  const activeTabUid = useSelector(selectActiveTabUid);
  const tabBarView = useSelector(selectTabBarView);
  const collections = useSelector(selectCollections);
  const workspace = useSelector(selectActiveWorkspace);
  const globalEnvironmentDraft = useSelector((state) => state.globalEnvironments.globalEnvironmentDraft);
  const apiSpecs = useSelector((state) => state.apiSpec.apiSpecs);
  const mockResponseEditors = useSelector((state) => state.collections.mockResponseEditors);
  const workspaceCollectionUid = workspace?.scratchCollectionUid;
  const workspaceName = workspace?.name || 'Untitled Workspace';

  const collectionsByUid = useMemo(() => new Map(collections.map((collection) => [collection.uid, collection])), [collections]);
  const getOwnerName = useCallback((collectionUid) => (collectionUid === workspaceCollectionUid
    ? workspaceName
    : collectionsByUid.get(collectionUid)?.name || 'Untitled Collection'), [collectionsByUid, workspaceCollectionUid, workspaceName]);

  const tabEntries = useMemo(() => tabs.map((tab) => buildTabEntry(tab, {
    collection: collectionsByUid.get(tab.collectionUid),
    ownerName: getOwnerName(tab.collectionUid),
    globalEnvironmentDraft,
    apiSpecs,
    mockResponseEditors
  })), [tabs, collectionsByUid, getOwnerName, globalEnvironmentDraft, apiSpecs, mockResponseEditors]);
  const collectionGroups = useMemo(() => getCollectionGroups(tabs, workspaceCollectionUid), [tabs, workspaceCollectionUid]);

  useEffect(() => {
    searchInputRef.current.focus();
  }, []);

  const searchTerms = getSearchTerms(query);
  const isSearching = searchTerms.length > 0;
  const matchingEntries = isSearching
    ? tabEntries.filter((entry) => matchesSearchTerms([entry.label.primary, entry.label.secondary, entry.label.method, entry.ownerName], searchTerms))
    : [];
  const shownSearchResults = matchingEntries.slice(0, MAX_SEARCH_RESULTS);
  const hiddenResultCount = matchingEntries.length - shownSearchResults.length;
  const activeCollectionUid = tabs.find((tab) => tab.uid === activeTabUid)?.collectionUid;
  const isByCollection = tabBarView === TAB_BAR_VIEW.BY_COLLECTION;

  const showAllTabs = () => {
    dispatch(setTabBarView({ view: TAB_BAR_VIEW.ALL_TABS }));
    onClose();
  };

  const showCollectionGroup = (group) => {
    dispatch(setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION, focusTabUid: pickTabToFocusInGroup(group, activeTabUid) }));
    onClose();
  };

  const openTab = (tabUid) => {
    dispatch(focusTab({ uid: tabUid }));
    onClose();
  };

  const closeTabs = (tabUids) => {
    const hasUnsavedTab = tabEntries.some((entry) => entry.hasUnsavedChanges && tabUids.includes(entry.tab.uid));
    if (hasUnsavedTab) {
      onClose();
    }
    onCloseTabs(tabUids);
  };

  const handleSearchKeyDown = (event) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (!isSearching || shownSearchResults.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (Math.min(highlightedIndex, shownSearchResults.length - 1) + step + shownSearchResults.length) % shownSearchResults.length;
      setHighlightedIndex(nextIndex);
      searchResultsRef.current.children[nextIndex].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openTab(shownSearchResults[Math.min(highlightedIndex, shownSearchResults.length - 1)].tab.uid);
    }
  };

  const renderOpenTabRow = (entry, index) => (
    <OpenTabRow
      key={entry.tab.uid}
      entry={entry}
      isHighlighted={isSearching && index === Math.min(highlightedIndex, shownSearchResults.length - 1)}
      methodColor={getMethodLabelColor(theme, entry.label.method)}
      onPick={() => openTab(entry.tab.uid)}
      onCloseTab={() => closeTabs([entry.tab.uid])}
    />
  );

  return (
    <StyledWrapper className="tab-groups-menu" role="dialog" aria-label="Tab groups" data-testid="tab-groups-menu">
      <div className="tab-groups-search">
        <IconSearch size={14} strokeWidth={1.5} />
        <input
          ref={searchInputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleSearchKeyDown}
          placeholder="Search tabs"
          data-testid="tab-groups-search"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
            <IconX size={13} />
          </button>
        )}
      </div>

      {isSearching ? (
        <>
          <div className="tab-groups-heading">Results</div>
          <div className="tab-groups-open-tabs" ref={searchResultsRef}>
            {shownSearchResults.map(renderOpenTabRow)}
            {hiddenResultCount > 0 && (
              <div className="tab-groups-empty" data-testid="tab-groups-more-results">{`${hiddenResultCount} more, keep typing`}</div>
            )}
            {matchingEntries.length === 0 && <div className="tab-groups-empty">No tabs match the search.</div>}
          </div>
        </>
      ) : (
        <>
          <GroupRow
            icon={<IconStack2 size={16} strokeWidth={1.5} />}
            name="All tabs"
            count={tabs.length}
            isActive={!isByCollection}
            closeLabel="Close all tabs"
            onPick={showAllTabs}
            onCloseTabs={() => closeTabs(tabs.map((tab) => tab.uid))}
            testId="tab-all-row"
            groupKind="all"
          />
          {collectionGroups.length > 0 && (
            <>
              <SectionHeading
                label="By collection"
                isFolded={foldedSections[PANEL_SECTION.BY_COLLECTION]}
                onToggle={() => onToggleSection(PANEL_SECTION.BY_COLLECTION)}
                testId="tab-groups-collections-toggle"
              />
              {!foldedSections[PANEL_SECTION.BY_COLLECTION] && collectionGroups.map((group) => {
                const name = getOwnerName(group.collectionUid);
                const GroupIcon = group.isWorkspace ? IconCategory : IconBox;
                return (
                  <GroupRow
                    key={group.collectionUid}
                    icon={<GroupIcon size={16} strokeWidth={1.5} />}
                    name={name}
                    count={group.tabUids.length}
                    isActive={isByCollection && group.collectionUid === activeCollectionUid}
                    closeLabel={`Close tabs of ${name}`}
                    onPick={() => showCollectionGroup(group)}
                    onCloseTabs={() => closeTabs(group.tabUids)}
                    testId="tab-collection-row"
                    groupKind={group.isWorkspace ? 'workspace' : 'collection'}
                  />
                );
              })}
            </>
          )}
          <SectionHeading
            label="Open tabs"
            count={tabs.length}
            isFolded={foldedSections[PANEL_SECTION.OPEN_TABS]}
            onToggle={() => onToggleSection(PANEL_SECTION.OPEN_TABS)}
            testId="tab-groups-open-tabs-toggle"
          />
          {!foldedSections[PANEL_SECTION.OPEN_TABS] && (
            <div className="tab-groups-open-tabs">
              {tabEntries.map(renderOpenTabRow)}
              {tabEntries.length === 0 && <div className="tab-groups-empty">No open tabs</div>}
            </div>
          )}
        </>
      )}
    </StyledWrapper>
  );
};

export default TabGroupPanel;
