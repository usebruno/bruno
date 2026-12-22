import React, { useState } from 'react';
import { IconPlus, IconApi, IconBrandGraphql, IconPlugConnected, IconCode } from '@tabler/icons';
import ActionIcon from 'ui/ActionIcon/index';
import MenuDropdown from 'ui/MenuDropdown';
import useCreateTransientRequest from 'hooks/useCreateTransientRequest';
import { PRESET_REQUEST_TYPES as REQUEST_TYPE } from 'utils/common/constants';

const REQUEST_TYPE_ITEMS = [
  { id: REQUEST_TYPE.HTTP, label: 'HTTP', Icon: IconApi },
  { id: REQUEST_TYPE.GRAPHQL, label: 'GraphQL', Icon: IconBrandGraphql },
  { id: REQUEST_TYPE.GRPC, label: 'gRPC', Icon: IconCode },
  { id: REQUEST_TYPE.WS, label: 'WebSocket', Icon: IconPlugConnected }
];

const CreateTransientRequest = ({ collectionUid }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { collection, collectionPresets, createRequest } = useCreateTransientRequest(collectionUid);

  const handleRightClick = (e) => {
    e.preventDefault();
    setMenuOpen(true);
  };

  // MenuDropdown toggles on every trigger click, but a left click creates a request and only a
  // right click opens the menu, so requests to open are ignored here.
  const handleMenuChange = (opened) => {
    if (!opened) setMenuOpen(false);
  };

  if (!collection) {
    return null;
  }

  const menuItems = REQUEST_TYPE_ITEMS.map(({ id, label, Icon }) => ({
    id,
    label,
    leftSection: <Icon size={16} strokeWidth={2} className="dropdown-icon" aria-hidden="true" />,
    onClick: () => createRequest(id)
  }));

  return (
    <MenuDropdown
      items={menuItems}
      opened={menuOpen}
      onChange={handleMenuChange}
      placement="bottom-end"
      data-testid="new-transient-request"
    >
      <ActionIcon
        onClick={() => createRequest(collectionPresets.requestType)}
        onContextMenu={handleRightClick}
        aria-label="New Transient Request"
        size="lg"
        style={{ marginBottom: '3px' }}
      >
        <IconPlus size={18} strokeWidth={1.5} />
      </ActionIcon>
    </MenuDropdown>
  );
};

export default CreateTransientRequest;
