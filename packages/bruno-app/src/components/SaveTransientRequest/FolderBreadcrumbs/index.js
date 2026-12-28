import React from 'react';
import { IconChevronRight, IconDots } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';

const FolderBreadcrumbs = ({
  collectionName,
  breadcrumbs,
  isAtRoot,
  onNavigateToRoot,
  onNavigateToBreadcrumb
}) => {
  const collapsed = breadcrumbs.length > 1 ? breadcrumbs.slice(0, -1) : [];
  const last = breadcrumbs.length > 0 ? breadcrumbs[breadcrumbs.length - 1] : null;

  const collapsedItems = collapsed.map((breadcrumb, index) => ({
    id: breadcrumb.uid,
    label: breadcrumb.name,
    title: breadcrumb.name,
    className: 'breadcrumb-collapsed-item',
    onClick: () => onNavigateToBreadcrumb(index)
  }));

  return (
    <div className="breadcrumb-container">
      <span
        className={`breadcrumb-collection-name ${!isAtRoot ? 'collection-name-breadcrumb' : ''}`}
        onClick={!isAtRoot ? onNavigateToRoot : undefined}
        title={collectionName}
      >
        {collectionName}
      </span>

      {collapsed.length > 0 && (
        <>
          <IconChevronRight size={16} strokeWidth={1.5} className="collection-name-chevron" />
          <MenuDropdown
            items={collapsedItems}
            placement="bottom-start"
            menuClassName="breadcrumb-collapsed-dropdown"
            data-testid="breadcrumb-collapsed"
          >
            <span className="breadcrumb-ellipsis-btn">
              <IconDots size={16} strokeWidth={2} />
            </span>
          </MenuDropdown>
        </>
      )}

      {last && (
        <>
          <IconChevronRight size={16} strokeWidth={1.5} className="collection-name-chevron" />
          <span
            className="collection-name-breadcrumb breadcrumb-last"
            onClick={(e) => {
              e.stopPropagation();
              onNavigateToBreadcrumb(breadcrumbs.length - 1);
            }}
            title={last.name}
          >
            {last.name}
          </span>
        </>
      )}

      {isAtRoot && <IconChevronRight size={16} strokeWidth={1.5} className="collection-name-chevron" />}
    </div>
  );
};

export default FolderBreadcrumbs;
