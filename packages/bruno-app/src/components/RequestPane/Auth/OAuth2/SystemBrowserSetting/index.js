import React from 'react';
import get from 'lodash/get';
import { useDispatch, useSelector } from 'react-redux';
import { Tooltip } from 'react-tooltip';
import { IconExternalLink } from '@tabler/icons';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { setPreferencesFocusSetting, updateActivePreferencesTab } from 'providers/ReduxStore/slices/app';
import useTooltipId from 'hooks/useTooltipId';
import StyledWrapper from './StyledWrapper';

const SystemBrowserSetting = ({ collectionUid }) => {
  const dispatch = useDispatch();
  const useSystemBrowser = useSelector((state) => get(state.app.preferences, 'request.oauth2.useSystemBrowser', false));
  const id = useTooltipId('oauth2-system-browser');
  const checkboxId = `${id}-checkbox`;
  const tooltipId = `${id}-tooltip`;

  const openPreferences = () => {
    dispatch(updateActivePreferencesTab({ tab: 'general' }));
    dispatch(setPreferencesFocusSetting({ settingId: 'oauth2.useSystemBrowser', requestedAt: Date.now() }));
    dispatch(addTab({ type: 'preferences', uid: `${collectionUid}-preferences`, collectionUid }));
  };

  return (
    <StyledWrapper className="flex items-center gap-2">
      <span className="read-only-setting flex items-center gap-2" data-tooltip-id={tooltipId}>
        <input
          id={checkboxId}
          type="checkbox"
          checked={Boolean(useSystemBrowser)}
          disabled
          data-testid="oauth2-use-system-browser"
        />
        <label htmlFor={checkboxId} className="block select-none">
          Use system browser for OAuth
        </label>
      </span>
      <span className="separator" aria-hidden="true">·</span>
      <button
        type="button"
        className="edit-in-preferences flex items-center gap-1"
        onClick={openPreferences}
        data-testid="oauth2-use-system-browser-edit-preferences"
      >
        Edit in Preferences
        <IconExternalLink size={12} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <Tooltip
        id={tooltipId}
        className="tooltip-mod"
        place="top"
        content="Global setting. Change it in Preferences."
      />
    </StyledWrapper>
  );
};

export default SystemBrowserSetting;
