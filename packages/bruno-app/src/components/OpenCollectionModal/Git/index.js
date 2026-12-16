import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { closeOpenCollectionModal } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import GitTabs from './GitTabs';
import StyledWrapper from './StyledWrapper';
import { GIT_PAGE_TABS } from './tabs';

const Git = () => {
  const dispatch = useDispatch();
  const isBusy = useSelector((state) => state.openCollectionModal.pageBusy);
  const askedTab = useSelector((state) => state.openCollectionModal.gitTab);
  const [activeId, setActiveId] = useState(() => (GIT_PAGE_TABS.some((tab) => tab.id === askedTab) ? askedTab : GIT_PAGE_TABS[0].id));
  const [openedWith, setOpenedWith] = useState({});

  const closeModal = () => dispatch(closeOpenCollectionModal());

  const openTab = (tabId, params = {}) => {
    if (isBusy || !GIT_PAGE_TABS.some((tab) => tab.id === tabId)) {
      return;
    }
    setOpenedWith((current) => ({ ...current, [tabId]: { params, count: (current[tabId]?.count || 0) + 1 } }));
    setActiveId(tabId);
  };

  const tabs = GIT_PAGE_TABS.map(({ id, label, panelTestId, component: TabContent }) => ({
    id,
    label,
    panelTestId,
    content: (
      <TabContent key={openedWith[id]?.count || 0} params={openedWith[id]?.params || {}} openTab={openTab} closeModal={closeModal} />
    )
  }));

  if (tabs.length === 1) {
    return (
      <StyledWrapper className="flex flex-col flex-1 min-h-0">
        <div className="git-page-panel flex flex-col flex-1 min-h-0 overflow-y-auto" data-testid={tabs[0].panelTestId}>
          {tabs[0].content}
        </div>
      </StyledWrapper>
    );
  }

  return (
    <StyledWrapper className="flex flex-col flex-1 min-h-0">
      <GitTabs tabs={tabs} activeId={activeId} onSelect={setActiveId} locked={isBusy} />
    </StyledWrapper>
  );
};

export default Git;
