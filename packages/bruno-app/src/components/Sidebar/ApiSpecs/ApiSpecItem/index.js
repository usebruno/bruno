import { openApiSpecTab } from 'providers/ReduxStore/slices/apiSpec';
import { showInFolder } from 'providers/ReduxStore/slices/collections/actions';
import ContextMenu from 'ui/ContextMenu';
import MenuDropdown from 'ui/MenuDropdown';
import ActionIcon from 'ui/ActionIcon';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import { useIsMockServerEnabled } from 'utils/mock-server/is-enabled';
import { isApiSpecTabForPathname } from 'utils/api-specs';
import { isOpenApiSpec } from 'utils/importers/openapi-collection';
import brunoPath from 'utils/common/path';
import { IconDots } from '@tabler/icons';
import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import CreateMockServerModal from 'components/MockServer/CreateMockServerModal';
import RenameApiSpec from 'components/Sidebar/ApiSpecs/RenameApiSpec';
import CloneApiSpec from 'components/Sidebar/ApiSpecs/CloneApiSpec';
import RemoveApiSpec from 'components/Sidebar/ApiSpecs/RemoveApiSpec';
import DeleteApiSpec from 'components/Sidebar/ApiSpecs/DeleteApiSpec';
import GenerateCollectionFromSpec from 'components/Sidebar/ApiSpecs/GenerateCollectionFromSpec';
import { getApiSpecMenuItems } from './getApiSpecMenuItems';

const ApiSpecItem = ({ apiSpec }) => {
  const dispatch = useDispatch();
  const { dropdownContainerRef } = useSidebarAccordion();
  const isMockServerEnabled = useIsMockServerEnabled();
  const [contextMenuPosition, setContextMenuPosition] = useState(null);

  const isActive = useSelector((state) => {
    const activeTab = state.tabs.tabs.find((tab) => tab.uid === state.tabs.activeTabUid);
    return isApiSpecTabForPathname(activeTab, apiSpec?.pathname);
  });

  const [renameApiSpecModal, setRenameApiSpecModal] = useState(false);
  const [cloneApiSpecModal, setCloneApiSpecModal] = useState(false);
  const [removeApiSpecModal, setRemoveApiSpecModal] = useState(false);
  const [generateCollectionModal, setGenerateCollectionModal] = useState(false);
  const [mockServerModal, setMockServerModal] = useState(false);
  const [deleteApiSpecModal, setDeleteApiSpecModal] = useState(false);
  const [isKeyboardFocused, setIsKeyboardFocused] = useState(false);

  const openApiSpec = () => {
    dispatch(openApiSpecTab(apiSpec));
  };

  const handleRowKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    openApiSpec();
  };

  const handleRightClick = (e) => {
    // The menu itself is rendered outside the row. A right-click on one of its items must not open the menu again.
    if (!e.currentTarget.contains(e.target)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    setContextMenuPosition({ x: e.clientX, y: e.clientY });
  };

  const handleReveal = () => {
    dispatch(showInFolder(brunoPath.normalize(apiSpec.pathname))).catch((error) => {
      console.error('Error revealing the API spec', error);
      toast.error('Error revealing the API spec');
    });
  };

  const handleGenerateCollection = () => {
    if (!isOpenApiSpec(apiSpec.resolvedJson || apiSpec.json)) {
      toast.error('This file is not a valid OpenAPI document');
      return;
    }
    setGenerateCollectionModal(true);
  };

  const menuItems = getApiSpecMenuItems({
    isMockServerEnabled,
    handlers: {
      'generate-collection': handleGenerateCollection,
      'create-mock-server': () => setMockServerModal(true),
      'clone': () => setCloneApiSpecModal(true),
      'rename': () => setRenameApiSpecModal(true),
      'reveal': handleReveal,
      'remove': () => setRemoveApiSpecModal(true),
      'delete': () => setDeleteApiSpecModal(true)
    }
  });

  return (
    <>
      {renameApiSpecModal && <RenameApiSpec apiSpec={apiSpec} onClose={() => setRenameApiSpecModal(false)} />}
      {cloneApiSpecModal && <CloneApiSpec apiSpec={apiSpec} onClose={() => setCloneApiSpecModal(false)} />}
      {removeApiSpecModal && <RemoveApiSpec apiSpec={apiSpec} onClose={() => setRemoveApiSpecModal(false)} />}
      {deleteApiSpecModal && <DeleteApiSpec apiSpec={apiSpec} onClose={() => setDeleteApiSpecModal(false)} />}
      {generateCollectionModal && (
        <GenerateCollectionFromSpec apiSpec={apiSpec} onClose={() => setGenerateCollectionModal(false)} />
      )}
      {mockServerModal && isMockServerEnabled && (
        <CreateMockServerModal
          defaultSourceType="spec"
          defaultApiSpecUid={apiSpec.uid}
          onClose={() => setMockServerModal(false)}
        />
      )}
      <div
        className={`flex flex-grow api-spec-item items-center overflow-hidden w-full justify-between ${
          isActive && !isKeyboardFocused ? 'active' : ''
        } ${isKeyboardFocused ? 'api-spec-keyboard-focused' : ''}`}
        tabIndex={0}
        data-testid="sidebar-api-spec-row"
        data-selected={isActive ? 'true' : undefined}
        onFocus={() => setIsKeyboardFocused(true)}
        onBlur={() => setIsKeyboardFocused(false)}
        onKeyDown={handleRowKeyDown}
      >
        <div
          className="cursor-pointer flex items-center flex-grow w-[80%] pl-3 justify-between"
          onClick={openApiSpec}
          onContextMenu={handleRightClick}
        >
          <span className="flex-nowrap whitespace-nowrap overflow-ellipsis overflow-hidden w-full">
            {apiSpec?.name}
          </span>
        </div>
        <div className="pr-2">
          <MenuDropdown
            items={menuItems}
            placement="bottom-start"
            appendTo={dropdownContainerRef?.current || document.body}
            popperOptions={{ strategy: 'fixed' }}
            data-testid="api-spec-actions"
          >
            <ActionIcon className="apispec-row-actions">
              <IconDots size={18} />
            </ActionIcon>
          </MenuDropdown>
        </div>
        {contextMenuPosition && (
          <ContextMenu
            visible
            position={contextMenuPosition}
            items={menuItems}
            onClose={() => setContextMenuPosition(null)}
            placement="bottom-start"
            offset={[0, 0]}
            appendTo={dropdownContainerRef?.current || document.body}
            popperOptions={{ strategy: 'fixed' }}
            data-testid="api-spec-actions"
          />
        )}
      </div>
    </>
  );
};

export default ApiSpecItem;
