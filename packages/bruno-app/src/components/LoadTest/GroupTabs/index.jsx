import React from 'react';
import { IconDots, IconPlus } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';

/**
 * Tabs for user groups above the run order: each group has its own requests,
 * order and setup/teardown, and a share of the virtual users.
 */
const GroupTabs = ({ groups, activeId, users, disabled, onSelect, onAdd, onRename, onShare, onDuplicate, onDelete, onBalance }) => {
  const multiple = groups.length > 1;
  const active = groups.find((group) => group.id === activeId) || groups[0];
  const sum = groups.reduce((total, group) => total + (Number(group.share) || 0), 0);

  return (
    <div className="group-tabs-block flex flex-col gap-2" data-testid="load-test-groups">
      <div className="group-tabs" role="tablist">
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            role="tab"
            aria-selected={group.id === active.id}
            className={`group-tab ${group.id === active.id ? 'is-active' : ''}`}
            onClick={() => onSelect(group.id)}
            data-testid={`load-test-group-tab-${group.id}`}
          >
            <span className="truncate">{group.name}</span>
            {multiple && <span className="group-share">{Number(group.share) || 0}%</span>}
          </button>
        ))}
        <button type="button" className="group-add" disabled={disabled} onClick={onAdd} title="Add a group of users with its own flow" data-testid="load-test-add-group">
          <IconPlus size={12} /> Group
        </button>
      </div>

      {multiple && (
        <div className="group-settings flex items-end gap-3">
          <label className="flex flex-col gap-1 flex-1 min-w-0">
            <span className="field-label">Group name</span>
            <input className="textbox" value={active.name} disabled={disabled} maxLength={60} onChange={(event) => onRename(event.target.value)} data-testid="load-test-group-name" />
          </label>
          <label className="flex flex-col gap-1 w-36">
            <span className="field-label">Share of users</span>
            <span className="flex items-stretch">
              <input className="textbox w-full with-suffix" type="number" min="0" max="100" value={active.share} disabled={disabled} onChange={(event) => onShare(event.target.value)} data-testid="load-test-group-share" />
              <span className="suffix">%</span>
            </span>
          </label>
          <span className="text-xs text-muted pb-2 whitespace-nowrap" data-testid="load-test-group-users">≈ {Math.round(((Number(active.share) || 0) * users) / 100).toLocaleString()} users</span>
          <MenuDropdown
            placement="bottom-end"
            data-testid="load-test-group-menu"
            items={[
              { id: 'duplicate', label: 'Duplicate group', onClick: onDuplicate, disabled },
              { id: 'delete', label: 'Delete group', onClick: onDelete, disabled }
            ]}
          >
            <button type="button" className="group-menu-button" aria-label="Group actions" disabled={disabled}>
              <IconDots size={16} strokeWidth={1.5} />
            </button>
          </MenuDropdown>
        </div>
      )}

      {multiple && sum !== 100 && (
        <div className="warning text-xs flex items-center gap-2" data-testid="load-test-share-warning">
          Shares add up to {sum}%; they must total 100%.
          <button type="button" className="link-button" disabled={disabled} onClick={onBalance} data-testid="load-test-balance-shares">Split evenly</button>
        </div>
      )}
    </div>
  );
};

export default GroupTabs;
