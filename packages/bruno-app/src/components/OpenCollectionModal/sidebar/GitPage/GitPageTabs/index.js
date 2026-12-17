import React, { useId } from 'react';
import classnames from 'classnames';
import Tab from 'components/Tab';
import StyledWrapper from './StyledWrapper';

const TAB_KEY_STEPS = { ArrowRight: 1, ArrowLeft: -1 };

const focusTabFromKey = (event) => {
  const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
  const currentIndex = tabs.indexOf(document.activeElement);
  if (currentIndex === -1) {
    return;
  }

  let nextIndex;
  if (event.key in TAB_KEY_STEPS) {
    nextIndex = (currentIndex + TAB_KEY_STEPS[event.key] + tabs.length) % tabs.length;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = tabs.length - 1;
  } else {
    return;
  }

  event.preventDefault();
  tabs[nextIndex].focus();
};

// Every panel stays mounted; the hidden ones are inert, so a tab switch keeps what the user typed.
const GitPageTabs = ({ tabs, activeId, onSelect, locked }) => {
  const idPrefix = useId();
  const tabElementId = (tabId) => `${idPrefix}-tab-${tabId}`;
  const panelElementId = (tabId) => `${idPrefix}-panel-${tabId}`;

  return (
    <StyledWrapper className="flex flex-col flex-1 min-h-0">
      <div className="git-tabs flex mx-5" role="tablist" aria-label="Git source" onKeyDown={focusTabFromKey} data-testid="open-collection-git-tabs">
        {tabs.map((tab) => (
          <Tab
            key={tab.id}
            id={tabElementId(tab.id)}
            aria-controls={panelElementId(tab.id)}
            tabIndex={tab.id === activeId ? 0 : -1}
            name={tab.id}
            label={tab.label}
            isActive={tab.id === activeId}
            aria-disabled={locked && tab.id !== activeId ? true : undefined}
            onClick={(tabId) => !locked && tabId !== activeId && onSelect(tabId)}
            data-testid={`open-collection-git-tab-${tab.id}`}
          />
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={panelElementId(tab.id)}
          role="tabpanel"
          aria-labelledby={tabElementId(tab.id)}
          className={classnames('git-page-panel flex flex-col flex-1 min-h-0 overflow-y-auto pt-4', { hidden: tab.id !== activeId })}
          inert={tab.id !== activeId}
          data-testid={tab.panelTestId}
        >
          {tab.content}
        </div>
      ))}
    </StyledWrapper>
  );
};

export default GitPageTabs;
