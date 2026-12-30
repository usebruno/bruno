import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import classnames from 'classnames';
import { IconBox, IconCategory, IconChevronDown } from '@tabler/icons';
import Popover from 'ui/Popover';
import Portal from 'ui/Portal';
import Tooltip from 'ui/Tooltip';
import SaveRequestsModal from 'providers/App/ConfirmAppClose/SaveRequestsModal';
import { TAB_BAR_VIEW } from 'utils/tabs/visible';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { selectActiveTabCollectionUid, selectOnScreenWorkspaceUid, selectTabBarView, selectTabOwnerName } from 'src/selectors/tab';
import TabGroupPanel, { PANEL_SECTION } from './TabGroupPanel';
import StyledWrapper from './StyledWrapper';

const TabGroupSwitcher = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [closingTabUids, setClosingTabUids] = useState([]);
  const [flashCount, setFlashCount] = useState(0);
  const [foldedSections, setFoldedSections] = useState({ [PANEL_SECTION.BY_COLLECTION]: false, [PANEL_SECTION.OPEN_TABS]: true });
  const tabBarView = useSelector(selectTabBarView);
  const onScreenWorkspaceUid = useSelector(selectOnScreenWorkspaceUid);
  const activeCollectionUid = useSelector(selectActiveTabCollectionUid);
  const activeGroupName = useSelector((state) => (activeCollectionUid ? selectTabOwnerName(state, activeCollectionUid) : ''));
  const isWorkspaceGroup = useSelector((state) => Boolean(activeCollectionUid) && selectActiveWorkspace(state)?.scratchCollectionUid === activeCollectionUid);
  const [lastRendered, setLastRendered] = useState({ workspaceUid: onScreenWorkspaceUid, collectionUid: activeCollectionUid, view: tabBarView });

  const hasWorkspaceChanged = lastRendered.workspaceUid !== onScreenWorkspaceUid;
  if (hasWorkspaceChanged || lastRendered.collectionUid !== activeCollectionUid || lastRendered.view !== tabBarView) {
    const switchedCollectionInByCollection = !hasWorkspaceChanged
      && tabBarView === TAB_BAR_VIEW.BY_COLLECTION
      && lastRendered.view === TAB_BAR_VIEW.BY_COLLECTION
      && Boolean(lastRendered.collectionUid)
      && Boolean(activeCollectionUid);
    setLastRendered({ workspaceUid: onScreenWorkspaceUid, collectionUid: activeCollectionUid, view: tabBarView });
    if (switchedCollectionInByCollection) {
      setFlashCount((count) => count + 1);
    }
    if (hasWorkspaceChanged) {
      setIsOpen(false);
    }
  }

  const showsGroupName = tabBarView === TAB_BAR_VIEW.BY_COLLECTION && Boolean(activeCollectionUid);
  const GroupIcon = isWorkspaceGroup ? IconCategory : IconBox;

  const closePanelOnOutsideClick = (instance, event) => {
    if (event?.target?.closest?.('[data-tippy-root]')) {
      return;
    }
    setIsOpen(false);
  };

  return (
    <StyledWrapper className="tab-group-switcher">
      {closingTabUids.length > 0 && (
        <Portal>
          <SaveRequestsModal forceCloseTabs={true} tabUidsToClose={closingTabUids} onClose={() => setClosingTabUids([])} />
        </Portal>
      )}
      <Popover
        visible={isOpen}
        onClickOutside={closePanelOnOutsideClick}
        placement="bottom-end"
        appendTo={document.body}
        noPadding
        icon={(
          <button
            type="button"
            className={classnames('tab-group-badge', { 'icon-only': !showsGroupName })}
            onClick={() => setIsOpen((open) => !open)}
            aria-label={showsGroupName ? `Tab group: ${activeGroupName}` : 'Tab groups'}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            data-testid="tab-groups-badge"
          >
            {flashCount > 0 && <span key={flashCount} className="tab-group-badge-flash" aria-hidden="true" />}
            {showsGroupName && (
              <>
                <GroupIcon size={13} strokeWidth={1.5} className="flex-shrink-0" />
                <span className="tab-group-badge-name">{activeGroupName}</span>
              </>
            )}
            <IconChevronDown size={showsGroupName ? 13 : 16} strokeWidth={1.75} className="flex-shrink-0" />
          </button>
        )}
      >
        {isOpen && (
          <TabGroupPanel
            onClose={() => setIsOpen(false)}
            onCloseTabs={(tabUids) => setClosingTabUids(tabUids)}
            foldedSections={foldedSections}
            onToggleSection={(section) => setFoldedSections((folded) => ({ ...folded, [section]: !folded[section] }))}
          />
        )}
      </Popover>
      {!showsGroupName && !isOpen && <Tooltip anchorSelect=".tab-group-badge.icon-only" content="Tabs" place="bottom" />}
    </StyledWrapper>
  );
};

export default TabGroupSwitcher;
