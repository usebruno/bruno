import React from 'react';
import { useDispatch } from 'react-redux';
import Markdown from 'components/MarkDown';
import { openAppTab } from 'providers/ReduxStore/slices/tabs/actions';
import { updateActivePreferencesTab } from 'providers/ReduxStore/slices/app';
import changelogContent from './CHANGELOG.md';
import StyledWrapper from './StyledWrapper';

const PREFERENCE_LINKS = {
  // Preferences links mapping
};

const content = changelogContent;

const ChangelogTab = () => {
  const dispatch = useDispatch();

  const handleClick = (event) => {
    const anchor = event.target;
    if (!anchor) return;

    const preferencesTab = PREFERENCE_LINKS[anchor.getAttribute('href')];
    if (!preferencesTab) return;

    event.preventDefault();
    dispatch(updateActivePreferencesTab({ tab: preferencesTab }));
    dispatch(openAppTab('preferences'));
  };

  return (
    <StyledWrapper>
      <div className="changelog-body" onClick={handleClick}>
        <Markdown content={content} hideLinkPopover={true} />
      </div>
    </StyledWrapper>
  );
};

export default ChangelogTab;
