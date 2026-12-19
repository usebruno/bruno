import React, { createRef } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes';
import MenuDropdown from './index';

const ITEMS = [
  { id: 'rename', label: 'Rename' },
  { id: 'delete', label: 'Delete' }
];

// Popper cannot lay out in jsdom, so the positioning layer is replaced by one that exposes what the
// menu asks it to anchor to. It renders the menu inline, so events inside it still bubble to the owner.
let mockDropdownPropsByPlacement;
jest.mock('components/Dropdown', () => ({
  icon,
  visible,
  placement,
  children,
  onContextMenu,
  ...props
}) => {
  mockDropdownPropsByPlacement = {
    ...mockDropdownPropsByPlacement,
    [placement]: { visible, onContextMenu, ...props }
  };
  return (
    <div onContextMenu={onContextMenu}>
      {icon}
      {visible && children}
    </div>
  );
});

// Mirrors a sidebar row: right-clicking the row re-opens the menu at the pointer.
const renderMenu = ({ onOwnerContextMenu = () => {}, ...menuProps } = {}) => {
  const menuRef = createRef();
  render(
    <ThemeProvider theme={themes.dark}>
      <div
        data-testid="owner"
        onContextMenu={(event) => {
          event.preventDefault();
          onOwnerContextMenu(event);
          menuRef.current.show({ x: event.clientX, y: event.clientY });
        }}
      >
        <MenuDropdown ref={menuRef} items={ITEMS} placement="bottom-start" {...menuProps}>
          <button type="button">trigger</button>
        </MenuDropdown>
      </div>
    </ThemeProvider>
  );
  return menuRef;
};

describe('MenuDropdown position', () => {
  let rootDropdownProps;

  beforeEach(() => {
    mockDropdownPropsByPlacement = {};
  });

  // The menu under test is always rendered with `placement="bottom-start"`; submenus use `right-start`.
  const getRootProps = () => mockDropdownPropsByPlacement['bottom-start'];

  it('opens the menu at the point passed to show()', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    rootDropdownProps = getRootProps();

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(rootDropdownProps.getReferenceClientRect()).toEqual({
      width: 0,
      height: 0,
      top: 80,
      bottom: 80,
      left: 120,
      right: 120
    });
    expect(rootDropdownProps.offset).toEqual([0, 0]);
  });

  it('opens the menu at the point passed to toggle()', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.toggle({ x: 40, y: 30 }));
    rootDropdownProps = getRootProps();

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(rootDropdownProps.getReferenceClientRect()).toMatchObject({ top: 30, bottom: 30, left: 40, right: 40 });
  });

  it('moves an already open menu when show() is called with a new point', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.show({ x: 320, y: 240 }));
    rootDropdownProps = getRootProps();

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(rootDropdownProps.getReferenceClientRect()).toMatchObject({ top: 240, bottom: 240, left: 320, right: 320 });
    expect(rootDropdownProps.offset).toEqual([0, 0]);
  });

  it('anchors the menu back to the trigger when show() is called without a point', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.show());
    rootDropdownProps = getRootProps();

    expect(rootDropdownProps.getReferenceClientRect).toBeNull();
    expect(rootDropdownProps.offset).toEqual([0, 10]);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('anchors the menu back to the trigger once it has been closed', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.hide());
    rootDropdownProps = getRootProps();

    expect(rootDropdownProps.getReferenceClientRect).toBeNull();
    expect(rootDropdownProps.offset).toEqual([0, 10]);

    fireEvent.click(screen.getByText('trigger'));
    rootDropdownProps = getRootProps();

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(rootDropdownProps.getReferenceClientRect).toBeNull();
  });

  it('keeps the offset to the trigger passed by the caller', () => {
    const menuRef = renderMenu({ offset: [0, 4] });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.hide());
    fireEvent.click(screen.getByText('trigger'));
    rootDropdownProps = getRootProps();

    expect(rootDropdownProps.offset).toEqual([0, 4]);
  });

  it('goes back to the reference rect passed by the caller once it has been closed', () => {
    const tabLabelRect = { width: 40, height: 20, top: 6, bottom: 26, left: 100, right: 140 };
    const menuRef = renderMenu({ getReferenceClientRect: () => tabLabelRect });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    expect(getRootProps().getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });

    act(() => menuRef.current.hide());

    expect(getRootProps().getReferenceClientRect()).toEqual(tabLabelRect);
  });

  it('keeps the menu where it opened when one of its items is right-clicked', () => {
    const onOwnerContextMenu = jest.fn();
    const menuRef = renderMenu({ onOwnerContextMenu });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    const defaultAllowed = fireEvent.contextMenu(screen.getByRole('menuitem', { name: 'Rename' }), {
      clientX: 300,
      clientY: 400
    });

    expect(defaultAllowed).toBe(false);
    expect(onOwnerContextMenu).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(getRootProps().getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });
  });

  it('keeps the parent menu anchored when an item in a nested submenu is right-clicked', () => {
    const onOwnerContextMenu = jest.fn();
    const menuRef = renderMenu({
      onOwnerContextMenu,
      items: [{ id: 'more', label: 'More', submenu: [{ id: 'nested', label: 'Nested' }] }]
    });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    fireEvent.mouseEnter(screen.getByRole('menuitem', { name: 'More' }));

    const nestedItem = screen.getByRole('menuitem', { name: 'Nested' });
    const defaultAllowed = fireEvent.contextMenu(nestedItem, { clientX: 500, clientY: 600 });

    expect(defaultAllowed).toBe(false);
    expect(onOwnerContextMenu).not.toHaveBeenCalled();
    expect(screen.getByRole('menuitem', { name: 'More' })).toBeInTheDocument();
    expect(getRootProps().getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });
  });
});
