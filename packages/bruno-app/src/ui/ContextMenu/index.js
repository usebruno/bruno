import React from 'react';
import MenuDropdown from 'ui/MenuDropdown';

/**
 * Displays a context menu at the cursor position.
 *
 * @param {Object} props
 * @param {boolean} props.visible
 * @param {{x: number, y: number}} props.position - Cursor coordinates relative to the viewport
 * @param {Array} props.items - MenuDropdown items
 * @param {function} props.onClose
 * @param {string} [props.placement='right-start']
 */

const ContextMenu = ({
  visible,
  position,
  items,
  onClose,
  placement = 'right-start',
  ...menuDropdownProps
}) => {
  const anchorStyle = {
    position: 'fixed',
    left: `${position?.x || 0}px`,
    top: `${position?.y || 0}px`,
    width: '1px',
    height: '1px',
    pointerEvents: 'none'
  };

  // The menu takes the focus when it opens. End that focus while the menu still exists: an owner that unmounts this
  // component on close removes the focused element with it, and would never get the blur event.
  const handleChange = (isOpen) => {
    if (isOpen) return;

    if (document.activeElement?.closest?.('[role="menu"]')) {
      document.activeElement.blur();
    }

    onClose();
  };

  return (
    <MenuDropdown
      items={items}
      placement={placement}
      opened={visible}
      onChange={handleChange}
      appendTo={document.body}
      {...menuDropdownProps}
    >
      <div style={anchorStyle} />
    </MenuDropdown>
  );
};

export default ContextMenu;
