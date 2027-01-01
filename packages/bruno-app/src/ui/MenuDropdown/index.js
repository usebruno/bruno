import React, { forwardRef, useRef, useCallback, useState, useImperativeHandle, useEffect, useMemo } from 'react';
import classnames from 'classnames';
import Popover from 'ui/Popover';
import useScrollLock from 'hooks/useScrollLock';
import SubMenuItem from './SubMenuItem';
import StyledWrapper from './StyledWrapper';

const NAVIGATION_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'];
const ACTION_KEYS = ['Enter', ' '];

// When a menu fits neither below nor above its trigger, open it beside the trigger instead.
// Popper then moves it up or down to keep it in the window, without covering the trigger.
const openBesideModifier = {
  name: 'flip',
  options: { fallbackPlacements: ['bottom-end', 'top-start', 'top-end', 'right-start', 'left-start'] }
};

const getNextIndex = (currentIndex, total, key, noFocus) => {
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  if (key === 'ArrowDown') return noFocus ? 0 : (currentIndex + 1) % total;
  if (key === 'ArrowUp') return noFocus ? total - 1 : (currentIndex - 1 + total) % total;
  return currentIndex;
};

/**
 * A reusable dropdown menu with keyboard navigation, grouped items and nested submenus.
 *
 * Supports flat items and grouped items ({ name, options }).
 *
 * Menu item properties:
 * - id: Unique identifier
 * - type: 'item' | 'label' | 'divider' (default: 'item')
 * - label: Display text
 * - leftSection / rightSection: React component or element
 * - shortcut: Display-only shortcut hint; the caller manages the actual binding
 * - ariaLabel: Accessible label
 * - onClick: Click handler
 * - title: Tooltip text
 * - disabled: Whether the item is disabled
 * - className: Additional CSS classes
 * - submenu: Nested menu items
 *
 * @param {Array} props.items - Menu items
 * @param {ReactNode} props.children - Dropdown trigger
 * @param {string} props.placement - Popover placement
 * @param {string} props.className - Dropdown class name
 * @param {string} props.selectedItemId - Selected item to focus on open
 * @param {Array<string>} props.activeItemIds - Items to highlight as active
 * @param {boolean} props.opened - Controlled open state
 * @param {function} props.onChange - Controlled open state change handler
 * @param {ReactNode} props.header - Content above menu items
 * @param {ReactNode} props.footer - Content below menu items
 * @param {boolean} props.showTickMark - Show checkmark on selected item
 * @param {boolean} props.showGroupDividers - Show dividers between groups
 * @param {string} props.groupStyle - 'action' or 'select' (uppercase labels and indented items)
 * @param {boolean} props.autoFocusFirstOption - Focus the first item on open
 * @param {string} props.submenuPlacement - 'right' or 'left'
 * @param {boolean} props.disabled - Prevent the dropdown from opening
 * @param {string} props.menuClassName - Menu container class name
 * @param {Object} props.popperOptions - Popper options, whose modifiers override the menu's own
 * @param {React.RefObject} props.scrollLockRef - Container whose scrolling is blocked while the menu is open
 * @param {React.Ref} ref - Exposes show, hide and toggle methods
 */
const MenuDropdown = forwardRef(({
  items = [],
  children,
  placement = 'bottom-end',
  className,
  selectedItemId,
  activeItemIds,
  opened,
  onChange,
  header,
  footer,
  showTickMark = true,
  showGroupDividers = true,
  groupStyle = 'action',
  autoFocusFirstOption = false,
  submenuPlacement = 'right',
  disabled = false,
  'data-testid': testId = 'menu-dropdown',
  menuClassName,
  popperOptions,
  scrollLockRef,
  ...dropdownProps
}, ref) => {
  const tippyRef = useRef();
  const selectedItemIdRef = useRef(selectedItemId);
  const autoFocusFirstOptionRef = useRef(autoFocusFirstOption);
  const [internalIsOpen, setInternalIsOpen] = useState(false);

  // Keep the latest values available to Tippy's lifecycle callbacks.
  useEffect(() => {
    selectedItemIdRef.current = selectedItemId;
  }, [selectedItemId]);

  useEffect(() => {
    autoFocusFirstOptionRef.current = autoFocusFirstOption;
  }, [autoFocusFirstOption]);

  const isControlled = opened !== undefined;
  const isOpen = isControlled ? opened : internalIsOpen;

  useScrollLock(scrollLockRef, isOpen && !disabled);

  const getMenuItems = useCallback(() => {
    const popper = tippyRef.current?.popper;
    if (!popper) return [];

    const menuContainer = popper.querySelector('[role="menu"]');
    if (!menuContainer) return [];

    return Array.from(
      menuContainer.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')
    );
  }, []);

  const updateOpenState = useCallback((newState) => {
    if (isControlled) {
      onChange?.(newState);
    } else {
      setInternalIsOpen(newState);
    }
  }, [isControlled, onChange]);

  const handleItemClick = useCallback((item) => {
    if (item.disabled) return;
    item.onClick?.();
    updateOpenState(false);
  }, [updateOpenState]);

  // Convert legacy grouped items into a flat list with labels and dividers.
  const normalizeItems = useCallback((itemsToNormalize) => {
    if (!Array.isArray(itemsToNormalize) || itemsToNormalize.length === 0) {
      return [];
    }

    const firstItem = itemsToNormalize[0];
    const isGrouped = firstItem != null && typeof firstItem === 'object' && 'options' in firstItem;

    if (isGrouped) {
      const result = [];

      itemsToNormalize.forEach((group, groupIndex) => {
        if (groupIndex > 0 && showGroupDividers) {
          result.push({ type: 'divider', id: `divider-${groupIndex}` });
        }

        if (group.name) {
          const normalizeGroupNameForId = (group.name || '').toLowerCase().replace(/ /g, '-');

          result.push({
            type: 'label',
            id: `label-${normalizeGroupNameForId}-${groupIndex}`,
            label: group.name,
            groupStyle
          });
        }

        group.options.forEach((option) => {
          result.push({
            id: option.id,
            label: option.label,
            type: 'item',
            onClick: option.onClick,
            disabled: option.disabled,
            className: option.className,
            leftSection: option.leftSection,
            rightSection: option.rightSection,
            shortcut: option.shortcut,
            ariaLabel: option.ariaLabel,
            title: option.title,
            submenu: option.submenu,
            groupStyle: groupStyle
          });
        });
      });

      return result;
    }

    return itemsToNormalize;
  }, [showGroupDividers, groupStyle]);

  const normalizedItems = useMemo(() => normalizeItems(items), [items, normalizeItems]);

  const enhancedItems = useMemo(() => {
    if (!showTickMark || selectedItemId == null) {
      return normalizedItems;
    }

    return normalizedItems.map((item) => {
      if (item.type && item.type !== 'item') {
        return item;
      }

      const isSelected = item.id === selectedItemId;

      // Preserve any custom right section provided by the caller.
      if (isSelected && !item.rightSection) {
        return {
          ...item,
          rightSection: <span className="ml-auto">✓</span>
        };
      }

      return item;
    });
  }, [normalizedItems, showTickMark, selectedItemId]);

  const hasShortcuts = enhancedItems.some((item) => item.shortcut);

  const clearFocusedClass = (menuContainer) => {
    if (menuContainer) {
      menuContainer.querySelectorAll('.dropdown-item-focused').forEach((el) => {
        el.classList.remove('dropdown-item-focused');
      });
    }
  };

  const focusMenuItem = (item, addFocusedClass = true) => {
    if (item) {
      const menuContainer = item.closest('[role="menu"]');
      clearFocusedClass(menuContainer);

      if (addFocusedClass) {
        item.classList.add('dropdown-item-focused');
      }

      item.focus();

      // scrollIntoView may not be available in jsdom.
      if (typeof item.scrollIntoView === 'function') {
        item.scrollIntoView({ block: 'nearest' });
      }
    }
  };

  const handleMenuKeyDown = useCallback((e) => {
    const itemsToNavigate = getMenuItems();
    if (itemsToNavigate.length === 0) return;

    const currentIndex = itemsToNavigate.findIndex((el) => el === document.activeElement);
    const isNoMenuItemFocused = currentIndex === -1;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      updateOpenState(false);
      return;
    }

    if (ACTION_KEYS.includes(e.key) && !isNoMenuItemFocused) {
      e.preventDefault();
      e.stopPropagation();

      const currentItem = itemsToNavigate[currentIndex];
      const itemId = currentItem?.getAttribute('data-item-id');
      const item = enhancedItems.find((i) => i.id === itemId);

      if (item && !item.disabled) {
        handleItemClick(item);
      }

      return;
    }

    if (NAVIGATION_KEYS.includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();

      const nextIndex = getNextIndex(currentIndex, itemsToNavigate.length, e.key, isNoMenuItemFocused);
      focusMenuItem(itemsToNavigate[nextIndex], true);
      return;
    }

    // Wait for document-level shortcut handlers. Close the menu if a shortcut was handled.
    const { nativeEvent } = e;
    setTimeout(() => {
      if (nativeEvent.defaultPrevented) updateOpenState(false);
    });
  }, [getMenuItems, enhancedItems, handleItemClick, updateOpenState]);

  const handleTriggerClick = useCallback(() => {
    if (disabled) return;
    updateOpenState(!isOpen);
  }, [disabled, isOpen, updateOpenState]);

  const handleClickOutside = useCallback((instance, event) => {
    // Submenus render in separate Tippy poppers, so clicks inside them should not close the parent menu.
    if (event?.target?.closest?.('[data-tippy-root]')) {
      return;
    }

    updateOpenState(false);
  }, [updateOpenState]);

  useImperativeHandle(ref, () => ({
    show: () => {
      updateOpenState(true);
    },
    hide: () => {
      updateOpenState(false);
    },
    toggle: () => {
      updateOpenState(!isOpen);
    }
  }), [updateOpenState, isOpen]);

  const onDropdownCreate = useCallback((ref) => {
    tippyRef.current = ref;

    if (ref) {
      ref.setProps({
        onShow: () => {
          // Wait until the menu DOM is ready before setting focus.
          requestAnimationFrame(() => {
            const menuContainer = ref.popper?.querySelector('[role="menu"]');
            if (!menuContainer) return;

            const menuItems = Array.from(
              menuContainer.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')
            );

            const currentSelectedItemId = selectedItemIdRef.current;

            if (currentSelectedItemId != null) {
              // Data attributes are always strings.
              const selectedItemIdStr = String(currentSelectedItemId);
              const selectedItem = menuItems.find(
                (item) => item.getAttribute('data-item-id') === selectedItemIdStr
              );

              if (selectedItem) {
                focusMenuItem(selectedItem, true);
                return;
              }
            }

            if (autoFocusFirstOptionRef.current && menuItems.length > 0) {
              focusMenuItem(menuItems[0], true);
              return;
            }

            menuContainer.focus();
          });
        },
        onHide: () => {
          const menuContainer = ref.popper?.querySelector('[role="menu"]');
          clearFocusedClass(menuContainer);
        }
      });
    }
  }, []);

  const renderSection = (section) => {
    if (!section) return null;

    if (typeof section === 'function') {
      const SectionComponent = section;
      return <SectionComponent size={16} stroke={1.5} className="dropdown-icon" aria-hidden="true" />;
    }

    return section;
  };

  const getMenuItemProps = (item, extraProps = {}) => {
    const selectIndentClass = item.groupStyle === 'select' ? 'dropdown-item-select' : '';
    const isActive = item.id === selectedItemId || activeItemIds?.includes(item.id);
    const activeClass = isActive ? 'dropdown-item-active' : '';

    const { className: extraClassName, ...restExtraProps } = extraProps;

    return {
      'className': `dropdown-item ${item.disabled ? 'disabled' : ''} ${selectIndentClass} ${activeClass} ${extraClassName || ''} ${item.className || ''}`.trim(),
      'role': 'menuitem',
      'data-item-id': item.id,
      'tabIndex': item.disabled ? -1 : 0,
      'aria-label': item.ariaLabel,
      'aria-disabled': item.disabled,
      'aria-current': isActive ? 'true' : undefined,
      'title': item.title,
      'data-testid': `${testId}-${String(item.id).toLowerCase()}`,
      ...restExtraProps
    };
  };

  const renderMenuItemContent = (item, rightContent = null) => (
    <>
      {renderSection(item.leftSection)}
      <span className="dropdown-label">{item.label}</span>
      {item.shortcut ? (
        <kbd className="dropdown-shortcut" data-testid={`${testId}-${String(item.id).toLowerCase()}-shortcut`}>
          {item.shortcut}
        </kbd>
      ) : null}
      {rightContent}
    </>
  );

  const renderMenuItem = (item) => {
    if (item.submenu) {
      return (
        <SubMenuItem
          key={item.id}
          item={item}
          selectedItemId={selectedItemId}
          showTickMark={showTickMark}
          onRootClose={() => updateOpenState(false)}
          submenuPlacement={submenuPlacement}
          getMenuItemProps={getMenuItemProps}
          renderMenuItemContent={renderMenuItemContent}
          MenuDropdownComponent={MenuDropdown}
        />
      );
    }

    const itemProps = getMenuItemProps(item);

    const rightContent = item.rightSection ? (
      <div
        className="dropdown-right-section"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {renderSection(item.rightSection)}
      </div>
    ) : null;

    return (
      <div
        key={item.id}
        {...itemProps}
        onClick={() => !item.disabled && handleItemClick(item)}
      >
        {renderMenuItemContent(item, rightContent)}
      </div>
    );
  };

  const renderLabel = (item) => (
    <div
      key={item.id || `label-${item.label}`}
      className={`label-item ${item.groupStyle === 'select' ? 'label-select' : ''}`}
      role="presentation"
      data-testid={`${testId}-label-${(item.label || '').toLowerCase().replace(/ /g, '-')}`}
    >
      {item.groupStyle === 'select' ? (item.label || '').toUpperCase() : item.label || ''}
    </div>
  );

  const renderDivider = (item, index) => (
    <div key={item.id || `divider-${index}`} className="dropdown-separator" role="separator" />
  );

  const renderMenuContent = () => {
    let dividerIndex = 0;

    return enhancedItems.map((item) => {
      const itemType = item.type || 'item';

      if (itemType === 'label') {
        return renderLabel(item);
      }

      if (itemType === 'divider') {
        return renderDivider(item, dividerIndex++);
      }

      return renderMenuItem(item);
    });
  };

  // Open only fixed menus beside the trigger to avoid hiding items in scrollable containers.
  // Caller modifiers take precedence over default modifiers.
  const isFixed = popperOptions?.strategy === 'fixed';
  const menuPopperOptions = isFixed
    ? { ...popperOptions, modifiers: [openBesideModifier, ...(popperOptions.modifiers || [])] }
    : popperOptions;

  const disabledTriggerClassName = disabled ? 'cursor-not-allowed opacity-50' : undefined;

  const triggerElement = React.isValidElement(children)
    ? React.cloneElement(children, {
        'onClick': (e) => {
          children.props.onClick?.(e);
          handleTriggerClick();
        },
        'aria-expanded': isOpen,
        'aria-disabled': disabled || undefined,
        ...(disabled && { className: classnames(children.props.className, disabledTriggerClassName) }),
        // Preserve the trigger's existing test ID.
        'data-testid': children.props['data-testid'] || testId
      })
    : (
        <div
          onClick={handleTriggerClick}
          aria-expanded={isOpen}
          aria-disabled={disabled || undefined}
          className={disabledTriggerClassName}
          data-testid={testId}
        >
          {children}
        </div>
      );

  return (
    <Popover
      onCreate={onDropdownCreate}
      icon={triggerElement}
      placement={placement}
      className={className}
      visible={isOpen && !disabled}
      onClickOutside={handleClickOutside}
      popperOptions={menuPopperOptions}
      {...dropdownProps}
    >
      <StyledWrapper {...(testId && { 'data-testid': testId + '-dropdown' })}>
        {header && (
          <div className="dropdown-header-container">
            {header}
            <div className="dropdown-divider"></div>
          </div>
        )}
        <div
          role="menu"
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
          className={classnames(menuClassName, { 'has-shortcuts': hasShortcuts })}
        >
          {renderMenuContent()}
        </div>
        {footer && (
          <>
            <div className="dropdown-divider"></div>
            <div className="dropdown-footer-container">
              {footer}
            </div>
          </>
        )}
      </StyledWrapper>
    </Popover>
  );
});

export default MenuDropdown;
