import React, { useRef, useState } from 'react';
import { IconAlertCircle, IconX } from '@tabler/icons';
import Popover from 'ui/Popover';
import StyledWrapper from './StyledWrapper';

const SETUP_GUIDE_URL = 'https://docs.usebruno.com/auth/oauth2-2.0/system-browser';
const HOVER_CLOSE_DELAY_MS = 150;
const POPOVER_Z_INDEX = 15;
// Lines the popover up with the right edge of the Callback URL field
const POPOVER_OFFSET = [7, 10];

// Mounted only while the callback URL is custom, so it opens by default each time the URL becomes custom.
const WarningPopover = ({ onUseDefault }) => {
  const closeTimerRef = useRef(null);
  const [isPinned, setIsPinned] = useState(true);
  const [isHovered, setIsHovered] = useState(false);

  const close = () => {
    clearTimeout(closeTimerRef.current);
    setIsPinned(false);
    setIsHovered(false);
  };

  const handleMouseEnter = () => {
    clearTimeout(closeTimerRef.current);
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    closeTimerRef.current = setTimeout(() => setIsHovered(false), HOVER_CLOSE_DELAY_MS);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape' && isPinned) {
      event.stopPropagation();
      close();
    }
  };

  return (
    <StyledWrapper
      className="flex items-center"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onKeyDown={handleKeyDown}
    >
      <Popover
        visible={isPinned || isHovered}
        placement="bottom-end"
        offset={POPOVER_OFFSET}
        zIndex={POPOVER_Z_INDEX}
        onClickOutside={close}
        noPadding
        icon={(
          <button
            type="button"
            className="warning-trigger flex items-center"
            aria-label="This callback URL needs additional setup"
            onClick={() => setIsPinned(true)}
            data-testid="oauth2-callback-url-warning"
          >
            <IconAlertCircle size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      >
        <div className="warning-popover" data-testid="oauth2-callback-url-warning-popover">
          <div className="flex items-start justify-between gap-3">
            <p className="warning-title">This callback URL needs additional setup</p>
            <button
              type="button"
              className="warning-close flex items-center"
              aria-label="Close"
              onClick={close}
              data-testid="oauth2-callback-url-warning-close"
            >
              <IconX size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-4 mt-1">
            <button
              type="button"
              className="warning-action"
              onClick={() => window.ipcRenderer.openExternal(SETUP_GUIDE_URL)}
              data-testid="oauth2-callback-url-setup-guide"
            >
              Setup guide
            </button>
            {onUseDefault && (
              <button
                type="button"
                className="warning-action"
                onClick={onUseDefault}
                data-testid="oauth2-callback-url-use-default"
              >
                Use default callback URL
              </button>
            )}
          </div>
        </div>
      </Popover>
    </StyledWrapper>
  );
};

export default WarningPopover;
