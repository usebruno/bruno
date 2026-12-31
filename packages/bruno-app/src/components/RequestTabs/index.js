import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import classnames from 'classnames';
import { IconChevronRight, IconChevronLeft } from '@tabler/icons';
import { useSelector, useDispatch } from 'react-redux';
import { useDragDropManager } from 'react-dnd';
import { focusTab, reorderTabs } from 'providers/ReduxStore/slices/tabs';
import { revealTabInSidebar } from 'providers/ReduxStore/slices/collections/actions';
import PageHeader from './PageHeader';
import { getHeaderGroup } from './PageHeader/groups';
import RequestTab from './RequestTab';
import StyledWrapper from './StyledWrapper';
import DraggableTab from './DraggableTab';
import TabGroupSwitcher from './TabGroupSwitcher';
import CreateTransientRequest from 'components/CreateTransientRequest';
import ActionIcon from 'ui/ActionIcon/index';
import useMountActiveTabCollection from 'hooks/useMountActiveTabCollection';
import { TAB_BAR_VIEW } from 'utils/tabs/visible';
import { selectActiveWorkspace, selectCollections } from 'src/selectors/collections';
import { selectActiveTab, selectActiveTabUid, selectOnScreenWorkspaceUid, selectTabBarView, selectVisibleTabs } from 'src/selectors/tab';

const CHEVRON_SCROLL_STEP = 120;

const RequestTabs = () => {
  const dispatch = useDispatch();
  const tabsRef = useRef();
  const scrollContainerRef = useRef();
  const tabStripRef = useRef();
  const [tabOverflowStates, setTabOverflowStates] = useState({});
  const [showChevrons, setShowChevrons] = useState(false);
  const activeTabUid = useSelector(selectActiveTabUid);
  const activeTab = useSelector(selectActiveTab);
  const visibleTabs = useSelector(selectVisibleTabs);
  const tabBarView = useSelector(selectTabBarView);
  const onScreenWorkspaceUid = useSelector(selectOnScreenWorkspaceUid);
  const activeWorkspace = useSelector(selectActiveWorkspace);
  const collections = useSelector(selectCollections);
  const dragDropManager = useDragDropManager();
  useMountActiveTabCollection();

  const collectionsByUid = useMemo(() => new Map(collections.map((collection) => [collection.uid, collection])), [collections]);
  const activeCollection = activeTab ? collectionsByUid.get(activeTab.collectionUid) : null;
  const scratchCollectionUid = activeWorkspace?.scratchCollectionUid;
  const isScratchCollection = Boolean(activeCollection) && activeCollection.uid === scratchCollectionUid;
  const headerGroup = activeCollection ? getHeaderGroup(activeTab, isScratchCollection) : null;
  const newRequestCollectionUid = tabBarView === TAB_BAR_VIEW.BY_COLLECTION
    ? activeTab?.collectionUid || scratchCollectionUid
    : scratchCollectionUid || activeTab?.collectionUid;

  const createSetHasOverflow = useCallback((tabUid) => {
    return (hasOverflow) => {
      setTabOverflowStates((prev) => {
        if (prev[tabUid] === hasOverflow) {
          return prev;
        }
        return {
          ...prev,
          [tabUid]: hasOverflow
        };
      });
    };
  }, []);

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    const tabList = tabsRef.current;
    if (!scrollContainer || !tabList) {
      return;
    }

    const updateChevrons = () => setShowChevrons(tabList.scrollWidth > scrollContainer.clientWidth + 1);
    updateChevrons();
    const resizeObserver = new ResizeObserver(updateChevrons);
    resizeObserver.observe(scrollContainer);
    return () => resizeObserver.disconnect();
  }, [onScreenWorkspaceUid, visibleTabs.length, activeTabUid]);

  const visibleTabUidsKey = visibleTabs.map((tab) => tab.uid).join('|');
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const activeTabElement = tabsRef.current?.querySelector('.request-tab.active');
      if (typeof activeTabElement?.scrollIntoView !== 'function' || dragDropManager.getMonitor().isDragging()) {
        return;
      }
      activeTabElement.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTabUid, visibleTabUidsKey, dragDropManager]);

  if (!onScreenWorkspaceUid) {
    return null;
  }

  const getTabClassname = (tab) => {
    return classnames('request-tab select-none', {
      'active': tab.uid === activeTabUid,
      'has-overflow': tabOverflowStates[tab.uid]
    });
  };

  const handleClick = (tab) => {
    const isAlreadyActive = tab.uid === activeTabUid;

    dispatch(focusTab({ uid: tab.uid }));

    if (isAlreadyActive) {
      dispatch(revealTabInSidebar(tab.uid));
    }
  };

  const scrollTabs = (direction) => {
    scrollContainerRef.current?.scrollBy({
      left: direction * CHEVRON_SCROLL_STEP,
      behavior: 'smooth'
    });
  };

  return (
    <StyledWrapper>
      <div className={classnames('tab-strip', { 'has-tabs': visibleTabs.length > 0 })} ref={tabStripRef}>
        <div className={classnames('scroll-chevrons', { hidden: !showChevrons })}>
          <ActionIcon size="lg" onClick={() => scrollTabs(-1)} aria-label="Left Chevron">
            <IconChevronLeft size={18} strokeWidth={1.5} />
          </ActionIcon>
        </div>
        <div className="tabs-scroll-container" ref={scrollContainerRef}>
          <ul role="tablist" ref={tabsRef}>
            {visibleTabs.map((tab, index) => (
              <DraggableTab
                key={tab.uid}
                id={tab.uid}
                tabType={tab.type}
                index={index}
                onMoveTab={(source, target) => {
                  dispatch(reorderTabs({
                    sourceUid: source,
                    targetUid: target
                  }));
                }}
                className={getTabClassname(tab)}
                active={tab.uid === activeTabUid}
                onClick={() => handleClick(tab)}
              >
                <RequestTab
                  collectionRequestTabs={visibleTabs}
                  tabIndex={index}
                  tab={tab}
                  collection={collectionsByUid.get(tab.collectionUid)}
                  folderUid={tab.folderUid}
                  hasOverflow={tabOverflowStates[tab.uid]}
                  setHasOverflow={createSetHasOverflow(tab.uid)}
                  dropdownContainerRef={tabStripRef}
                />
              </DraggableTab>
            ))}
          </ul>
        </div>

        {newRequestCollectionUid && (
          <CreateTransientRequest collectionUid={newRequestCollectionUid} iconButtonProps={{ size: 'lg' }} />
        )}

        <div className={classnames('scroll-chevrons', { hidden: !showChevrons })}>
          <ActionIcon size="lg" onClick={() => scrollTabs(1)} aria-label="Right Chevron">
            <IconChevronRight size={18} strokeWidth={1.5} />
          </ActionIcon>
        </div>

        <TabGroupSwitcher />
      </div>
      {headerGroup && (
        <PageHeader collection={activeCollection} isScratchCollection={isScratchCollection} group={headerGroup} tab={activeTab} />
      )}
    </StyledWrapper>
  );
};

export default React.memo(RequestTabs);
