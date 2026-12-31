import { openApiSpecTab } from 'providers/ReduxStore/slices/apiSpec';
import MenuDropdown from 'ui/MenuDropdown';
import ActionIcon from 'ui/ActionIcon';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import { isApiSpecTabForPathname } from 'utils/api-specs';
import { IconDots } from '@tabler/icons';
import { useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import useApiSpecMenu from 'hooks/useApiSpecMenu';

const ApiSpecItem = ({ apiSpec }) => {
  const dispatch = useDispatch();
  const { dropdownContainerRef } = useSidebarAccordion();
  const menuDropdownRef = useRef(null);
  const { menuItems, dialogs } = useApiSpecMenu(apiSpec);

  const isActive = useSelector((state) => {
    const activeTab = state.tabs.tabs.find((tab) => tab.uid === state.tabs.activeTabUid);
    return isApiSpecTabForPathname(activeTab, apiSpec?.pathname);
  });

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
    e.preventDefault();
    e.stopPropagation();
    menuDropdownRef.current?.toggle();
  };

  return (
    <>
      {dialogs}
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
            ref={menuDropdownRef}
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
      </div>
    </>
  );
};

export default ApiSpecItem;
