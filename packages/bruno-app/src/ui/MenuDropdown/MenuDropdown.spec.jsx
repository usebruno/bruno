import '@testing-library/jest-dom';
import React, { createRef, useRef } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import MenuDropdown from './index';

const renderMenu = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <MenuDropdown
        items={[
          { id: 'rename', label: 'Rename' },
          { id: 'export', label: 'Export', disabled: true },
          { id: 'delete', label: 'Delete' }
        ]}
        {...props}
      >
        <button type="button">Actions</button>
      </MenuDropdown>
      <button type="button">Outside</button>
    </ThemeProvider>
  );

const trigger = () => screen.getByRole('button', { name: 'Actions' });
const menu = () => screen.queryByRole('menu');
const item = (name) => screen.getByRole('menuitem', { name });

describe('MenuDropdown', () => {
  let user;

  beforeEach(() => {
    user = userEvent.setup();
  });

  const openMenu = async () => {
    await user.click(trigger());
    await waitFor(() => expect(menu()).toHaveFocus());
  };

  describe('opening and closing', () => {
    it('toggles on trigger clicks', async () => {
      renderMenu();
      expect(menu()).not.toBeInTheDocument();
      expect(trigger()).toHaveAttribute('aria-expanded', 'false');

      await user.click(trigger());
      expect(menu()).toBeInTheDocument();
      expect(trigger()).toHaveAttribute('aria-expanded', 'true');

      await user.click(trigger());
      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });

    it('closes on an outside click', async () => {
      renderMenu();
      await user.click(trigger());
      await user.click(screen.getByRole('button', { name: 'Outside' }));

      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });

    it('does not open when disabled', async () => {
      renderMenu({ disabled: true });
      await user.click(trigger());

      expect(menu()).not.toBeInTheDocument();
      expect(trigger()).toHaveAttribute('aria-disabled', 'true');
    });

    it('reports changes and leaves the open state to the caller when controlled', async () => {
      const onChange = jest.fn();
      renderMenu({ opened: false, onChange });
      await user.click(trigger());

      expect(onChange).toHaveBeenCalledWith(true);
      expect(menu()).not.toBeInTheDocument();
    });

    it('opens and closes through its ref', async () => {
      const ref = createRef();
      renderMenu({ ref });

      act(() => ref.current.show());
      await waitFor(() => expect(menu()).toBeInTheDocument());

      act(() => ref.current.hide());
      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });
  });

  describe('choosing an item', () => {
    it('runs its action and closes', async () => {
      const onClick = jest.fn();
      renderMenu({ items: [{ id: 'rename', label: 'Rename', onClick }] });
      await user.click(trigger());
      await user.click(item('Rename'));

      expect(onClick).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });

    it('ignores a disabled item and stays open', async () => {
      const onClick = jest.fn();
      renderMenu({ items: [{ id: 'export', label: 'Export', disabled: true, onClick }] });
      await user.click(trigger());
      await user.click(item('Export'));

      expect(onClick).not.toHaveBeenCalled();
      expect(menu()).toBeInTheDocument();
    });
  });

  describe('keyboard', () => {
    it('moves with the arrow keys, skipping disabled items and wrapping around', async () => {
      renderMenu();
      await openMenu();

      await user.keyboard('{ArrowDown}');
      expect(item('Rename')).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(item('Delete')).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(item('Rename')).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(item('Delete')).toHaveFocus();
    });

    it('jumps to the first and last items with Home and End', async () => {
      renderMenu();
      await openMenu();

      await user.keyboard('{End}');
      expect(item('Delete')).toHaveFocus();
      await user.keyboard('{Home}');
      expect(item('Rename')).toHaveFocus();
    });

    it.each([['Enter', '{Enter}'], ['Space', ' ']])('runs the focused item on %s', async (_, key) => {
      const onClick = jest.fn();
      renderMenu({ items: [{ id: 'rename', label: 'Rename', onClick }] });
      await openMenu();
      await user.keyboard('{ArrowDown}');
      await user.keyboard(key);

      expect(onClick).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });

    it('closes on Escape', async () => {
      renderMenu();
      await openMenu();
      await user.keyboard('{Escape}');

      await waitFor(() => expect(menu()).not.toBeInTheDocument());
    });
  });

  describe('selected item', () => {
    it('is ticked, marked as current and focused on open', async () => {
      renderMenu({ selectedItemId: 'delete' });
      await user.click(trigger());

      const selected = item(/Delete/);
      expect(selected).toHaveTextContent('✓');
      expect(selected).toHaveAttribute('aria-current', 'true');
      await waitFor(() => expect(selected).toHaveFocus());
      expect(item('Rename')).not.toHaveTextContent('✓');
    });

    it('has no tick when showTickMark is off', async () => {
      renderMenu({ selectedItemId: 'delete', showTickMark: false });
      await user.click(trigger());

      expect(item('Delete')).not.toHaveTextContent('✓');
      expect(item('Delete')).toHaveAttribute('aria-current', 'true');
    });
  });

  describe('groups', () => {
    const items = [
      { name: 'Form', options: [{ id: 'multipart', label: 'Multipart' }] },
      { name: 'Raw', options: [{ id: 'json', label: 'JSON' }] }
    ];

    it('labels each group and divides them', async () => {
      renderMenu({ items });
      await user.click(trigger());

      expect(within(menu()).getByText('Form')).toBeInTheDocument();
      expect(within(menu()).getByText('Raw')).toBeInTheDocument();
      expect(within(menu()).getAllByRole('separator')).toHaveLength(1);
    });

    it('uppercases labels in the select style and can drop the dividers', async () => {
      renderMenu({ items, groupStyle: 'select', showGroupDividers: false });
      await user.click(trigger());

      expect(within(menu()).getByText('FORM')).toBeInTheDocument();
      expect(within(menu()).queryByRole('separator')).not.toBeInTheDocument();
    });
  });

  describe('handle overflow', () => {
    const getFallbackPlacements = async (props) => {
      renderMenu({ placement: 'bottom-start', ...props });
      await user.click(trigger());
      const { popperInstance } = menu().closest('[data-tippy-root]')._tippy;
      return popperInstance.state.orderedModifiers.find(({ name }) => name === 'flip').options.fallbackPlacements;
    };

    it('lets a fixed menu open beside its trigger, after trying below and above', async () => {
      expect(await getFallbackPlacements({ popperOptions: { strategy: 'fixed' } })).toEqual([
        'bottom-end',
        'top-start',
        'top-end',
        'right-start',
        'left-start'
      ]);
      expect(menu().closest('[data-tippy-root]')).toHaveStyle({ position: 'fixed' });
    });

    it('keeps the default placements for a menu bounded by its scroll container', async () => {
      expect(await getFallbackPlacements()).toBeUndefined();
    });

    it('lets the caller override the placements', async () => {
      const popperOptions = {
        strategy: 'fixed',
        modifiers: [{ name: 'flip', options: { fallbackPlacements: ['top-start'] } }]
      };

      expect(await getFallbackPlacements({ popperOptions })).toEqual(['top-start']);
    });
  });

  it('opens a submenu on hover and closes the whole menu when one of its items is chosen', async () => {
    const onClick = jest.fn();
    renderMenu({ items: [{ id: 'move', label: 'Move to', submenu: [{ id: 'auth', label: 'Auth', onClick }] }] });
    await user.click(trigger());
    expect(screen.queryByText('Auth')).not.toBeInTheDocument();

    await user.hover(item('Move to'));
    // user-event leaves the parent item on its way to the portaled submenu, which would close it.
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Auth' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(menu()).not.toBeInTheDocument());
  });
});

const rowMenuItems = [{ id: 'rename', label: 'Rename', onClick: jest.fn() }];

const ListWithRowMenu = ({ withScrollLock = true, showRow = true }) => {
  const containerRef = useRef(null);

  return (
    <ThemeProvider theme={themes.light}>
      <div ref={containerRef}>
        <div data-testid="list">
          {showRow && (
            <MenuDropdown
              items={rowMenuItems}
              appendTo={() => containerRef.current}
              scrollLockRef={withScrollLock ? containerRef : undefined}
              data-testid="row-menu"
            >
              <button type="button">Actions</button>
            </MenuDropdown>
          )}
        </div>
      </div>
      <div data-testid="main-panel" />
    </ThemeProvider>
  );
};

const openRowMenu = () => {
  fireEvent.click(screen.getByTestId('row-menu'));
  expect(screen.getByRole('menu')).toBeInTheDocument();
};

const scrollActions = [
  ['mouse wheel', (target) => !fireEvent.wheel(target)],
  ['touch swipe', (target) => !fireEvent.touchMove(target)]
];

describe.each(scrollActions)('Row menu scroll lock with %s', (scrollAction, isScrollBlocked) => {
  it('list does not scroll while the menu is open and scrolls again after it closes', () => {
    render(<ListWithRowMenu />);
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(false);

    openRowMenu();
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(true);

    fireEvent.click(screen.getByTestId('row-menu'));
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(false);
  });

  it('menu itself can still scroll', () => {
    render(<ListWithRowMenu />);
    openRowMenu();
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(true);

    expect(isScrollBlocked(screen.getByRole('menuitem', { name: 'Rename' }))).toBe(false);
  });

  it('areas outside the list can still scroll', () => {
    render(<ListWithRowMenu />);
    openRowMenu();
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(true);

    expect(isScrollBlocked(screen.getByTestId('main-panel'))).toBe(false);
  });

  it.each([
    ['pressing Escape', () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })],
    ['choosing an option', () => fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))]
  ])('list scrolls again after %s closes the menu', (closedBy, closeMenu) => {
    render(<ListWithRowMenu />);
    openRowMenu();
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(true);

    closeMenu();

    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(false);
  });

  it('list scrolls again if the row is removed while its menu is open', () => {
    const { rerender } = render(<ListWithRowMenu />);
    openRowMenu();
    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(true);

    rerender(<ListWithRowMenu showRow={false} />);

    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(false);
  });

  it('list keeps scrolling when no scroll lock is set', () => {
    render(<ListWithRowMenu withScrollLock={false} />);
    openRowMenu();

    expect(isScrollBlocked(screen.getByTestId('list'))).toBe(false);
  });
});
