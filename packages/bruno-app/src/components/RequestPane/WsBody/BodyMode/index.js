import React from 'react';
import { IconCaretDown } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';
import { humanizeRequestBodyMode } from 'utils/collections';
import StyledWrapper from './StyledWrapper';

const RAW_MODES = [
  { id: 'json', label: 'JSON' },
  { id: 'xml', label: 'XML' },
  { id: 'text', label: 'TEXT' }
];

const WSRequestBodyMode = ({ mode, onModeChange }) => {
  const menuItems = [
    { type: 'label', id: 'raw', label: 'Raw' },
    ...RAW_MODES.map((rawMode) => ({ ...rawMode, onClick: () => onModeChange(rawMode.id) }))
  ];

  // The menu test id prefixes each item's: Playwright looks for `ws-body-mode-item-<mode>`.
  return (
    <StyledWrapper>
      <div className="inline-flex items-center cursor-pointer body-mode-selector" data-testid="ws-body-mode-selector">
        <MenuDropdown
          items={menuItems}
          selectedItemId={mode}
          placement="bottom-end"
          appendTo={() => document.body}
          data-testid="ws-body-mode-item"
        >
          <div
            className="flex items-center justify-center pl-3 py-1 select-none selected-body-mode"
            data-testid="ws-body-mode-label"
          >
            {humanizeRequestBodyMode(mode)}
            {' '}
            <IconCaretDown className="caret ml-2" size={14} strokeWidth={2} />
          </div>
        </MenuDropdown>
      </div>
    </StyledWrapper>
  );
};
export default WSRequestBodyMode;
