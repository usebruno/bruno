import React from 'react';
import { IconDots } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';
import ActionIcon from 'ui/ActionIcon';
import { useTheme } from 'providers/Theme';

const MoreActionsButton = ({ items, menuTestId, triggerTestId }) => {
  const { theme } = useTheme();

  return (
    <MenuDropdown items={items} placement="bottom-end" data-testid={menuTestId}>
      <ActionIcon
        label="More actions"
        size="sm"
        data-testid={triggerTestId}
        style={{ border: `1px solid ${theme.border.border1}`, borderRadius: theme.border.radius.base, width: 24, marginRight: 4, marginLeft: 4 }}
      >
        <IconDots size={16} strokeWidth={1.5} />
      </ActionIcon>
    </MenuDropdown>
  );
};

export default MoreActionsButton;
