import classnames from 'classnames';
import { IconDotsVertical } from '@tabler/icons';
import { useEffect, useRef } from 'react';
import CountBadge from 'ui/CountBadge';
import MenuDropdown from 'ui/MenuDropdown';
import { TABS } from '../hooks/useNotifications';

const menuTrigger = (
  <span className="notif-menu-trigger" aria-label="Notifications menu">
    <IconDotsVertical size={16} strokeWidth={1.5} />
  </span>
);

const NotificationTabs = ({ activeTab, unreadCount, onTabChange, onMarkAllRead, onClearAll }) => {
  const menuRef = useRef(null);

  // Clicks inside the detail iframe don't bubble to the parent document, so
  // tippy's outside-click dismissal never fires. Closing on iframe focus covers it.
  useEffect(() => {
    const onWindowBlur = () => {
      if (document.activeElement?.tagName === 'IFRAME') {
        menuRef.current?.hide();
      }
    };
    window.addEventListener('blur', onWindowBlur);
    return () => window.removeEventListener('blur', onWindowBlur);
  }, []);

  const menuItems = [
    { id: 'mark-all-read', label: 'Mark all as read', disabled: unreadCount === 0, onClick: onMarkAllRead },
    { id: 'clear-all', label: 'Clear all', onClick: onClearAll }
  ];

  return (
    <div className="notif-tabs">
      <div className="notif-tab-group">
        <button
          type="button"
          className={classnames('notif-tab', { active: activeTab === TABS.ALL })}
          onClick={() => onTabChange(TABS.ALL)}
        >
          All
        </button>
        <button
          type="button"
          className={classnames('notif-tab', { active: activeTab === TABS.UNREAD })}
          onClick={() => onTabChange(TABS.UNREAD)}
        >
          Unread
          {unreadCount > 0 && (
            <CountBadge variant={activeTab === TABS.UNREAD ? 'default' : 'warning'}>{unreadCount}</CountBadge>
          )}
        </button>
      </div>
      <MenuDropdown ref={menuRef} items={menuItems} placement="bottom-end" data-testid="notifications-menu">
        {menuTrigger}
      </MenuDropdown>
    </div>
  );
};

export default NotificationTabs;
