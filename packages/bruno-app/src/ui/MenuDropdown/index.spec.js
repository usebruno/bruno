import { createRef } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import MenuDropdown from './index';

const ITEMS = [
  { id: 'rename', label: 'Rename' },
  { id: 'delete', label: 'Delete' }
];

// Popper cannot lay out in jsdom, so the positioning layer is replaced by one that exposes what the menu
// asks it to anchor to. It renders the menu inline, so events inside it still bubble to the owner, and it
// runs Tippy's show and hide hooks when `visible` changes, as the real popover does.
let popoverProps;
jest.mock('ui/Popover', () => {
  const { useRef, useEffect } = require('react');

  const PopoverMock = ({ icon, visible, children, onContextMenu, onCreate, ...props }) => {
    const popperRef = useRef(null);
    const hooks = useRef({});
    const wasVisible = useRef(false);

    popoverProps = { visible, onContextMenu, ...props };

    useEffect(() => {
      onCreate?.({ popper: popperRef.current, setProps: (next) => Object.assign(hooks.current, next) });
    }, [onCreate]);

    useEffect(() => {
      if (visible) {
        hooks.current.onShow?.();
        wasVisible.current = true;
      } else if (wasVisible.current) {
        wasVisible.current = false;
        hooks.current.onHide?.();
      }
    }, [visible]);

    return (
      <div ref={popperRef}>
        {icon}
        {visible && <div onContextMenu={onContextMenu}>{children}</div>}
      </div>
    );
  };

  return PopoverMock;
});

// Mirrors a sidebar row: right-clicking the row re-opens the menu at the pointer.
const renderMenu = ({ onOwnerContextMenu = () => {}, ...menuProps } = {}) => {
  const menuRef = createRef();
  render(
    <ThemeProvider>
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
  it('opens the menu at the point passed to show()', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(popoverProps.getReferenceClientRect()).toEqual({
      width: 0,
      height: 0,
      top: 80,
      bottom: 80,
      left: 120,
      right: 120
    });
    expect(popoverProps.offset).toEqual([0, 0]);
  });

  it('opens the menu at the point passed to toggle()', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.toggle({ x: 40, y: 30 }));

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(popoverProps.getReferenceClientRect()).toMatchObject({ top: 30, bottom: 30, left: 40, right: 40 });
  });

  it('anchors the menu back to the trigger once it has been closed', () => {
    const menuRef = renderMenu();

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.hide());

    expect(popoverProps.getReferenceClientRect).toBeNull();
    expect(popoverProps.offset).toEqual([0, 10]);

    fireEvent.click(screen.getByText('trigger'));

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(popoverProps.getReferenceClientRect).toBeNull();
  });

  it('keeps the offset to the trigger passed by the caller', () => {
    const menuRef = renderMenu({ offset: [0, 4] });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    act(() => menuRef.current.hide());
    fireEvent.click(screen.getByText('trigger'));

    expect(popoverProps.offset).toEqual([0, 4]);
  });

  it('goes back to the reference rect passed by the caller once it has been closed', () => {
    const callerRect = { width: 40, height: 20, top: 6, bottom: 26, left: 100, right: 140 };
    const menuRef = renderMenu({ getReferenceClientRect: () => callerRect });

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    expect(popoverProps.getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });

    act(() => menuRef.current.hide());

    expect(popoverProps.getReferenceClientRect()).toEqual(callerRect);
  });

  it('drops the point when a controlled menu is closed by its parent', () => {
    const onChange = jest.fn();
    const menuRef = createRef();
    const ui = (opened) => (
      <ThemeProvider>
        <MenuDropdown ref={menuRef} items={ITEMS} placement="bottom-start" opened={opened} onChange={onChange}>
          <button type="button">trigger</button>
        </MenuDropdown>
      </ThemeProvider>
    );
    const { rerender } = render(ui(true));

    act(() => menuRef.current.show({ x: 120, y: 80 }));
    expect(popoverProps.getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });

    // The parent closes the menu itself, then opens it again without passing a point
    rerender(ui(false));
    expect(popoverProps.getReferenceClientRect).toBeNull();

    rerender(ui(true));
    expect(popoverProps.getReferenceClientRect).toBeNull();
    expect(popoverProps.offset).toEqual([0, 10]);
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
    expect(popoverProps.getReferenceClientRect()).toMatchObject({ top: 80, left: 120 });
  });

  it('lets a right-click on the trigger through to the owner', () => {
    const onOwnerContextMenu = jest.fn();
    renderMenu({ onOwnerContextMenu });

    const defaultAllowed = fireEvent.contextMenu(screen.getByText('trigger'), { clientX: 60, clientY: 50 });

    expect(defaultAllowed).toBe(false);
    expect(onOwnerContextMenu).toHaveBeenCalledTimes(1);
    expect(popoverProps.getReferenceClientRect()).toMatchObject({ top: 50, left: 60 });
  });
});
