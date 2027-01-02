import React from 'react';
import { act, render, screen } from '@testing-library/react';
import ContextMenu from './index';

let menuProps;
jest.mock('ui/MenuDropdown', () => (props) => {
  menuProps = props;
  return <div data-testid="menu">{props.children}</div>;
});

const items = [{ id: 'rename', label: 'Rename' }];

const renderMenu = (props = {}) => {
  const onClose = jest.fn();
  render(<ContextMenu visible position={{ x: 120, y: 40 }} items={items} onClose={onClose} {...props} />);
  return onClose;
};

describe('ContextMenu', () => {
  it('opens the menu anchored at the cursor position', () => {
    renderMenu({ 'data-testid': 'row-menu', 'offset': [0, 0] });

    const anchor = screen.getByTestId('menu').firstElementChild;
    expect(anchor.style.position).toBe('fixed');
    expect(anchor.style.left).toBe('120px');
    expect(anchor.style.top).toBe('40px');

    expect(menuProps.opened).toBe(true);
    expect(menuProps.items).toBe(items);
    expect(menuProps.appendTo).toBe(document.body);
    expect(menuProps['data-testid']).toBe('row-menu');
    expect(menuProps.offset).toEqual([0, 0]);
    expect(menuProps.placement).toBe('right-start');
  });

  it('places the menu as given', () => {
    renderMenu({ placement: 'bottom-start' });

    expect(menuProps.placement).toBe('bottom-start');
  });

  it('closes when the menu hides itself', () => {
    const onClose = renderMenu();

    act(() => menuProps.onChange(true));
    expect(onClose).not.toHaveBeenCalled();

    act(() => menuProps.onChange(false));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ends the focus of its menu before it closes', () => {
    const onClose = renderMenu();
    const menu = document.createElement('div');
    const menuItem = document.createElement('button');
    menu.setAttribute('role', 'menu');
    menu.appendChild(menuItem);
    document.body.appendChild(menu);
    menuItem.focus();
    const focusOut = jest.fn();
    menu.addEventListener('focusout', focusOut);

    try {
      act(() => menuProps.onChange(false));

      expect(document.activeElement).toBe(document.body);
      expect(focusOut).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      menu.remove();
    }
  });

  it('leaves a focus outside the menu alone', () => {
    const onClose = renderMenu();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    try {
      act(() => menuProps.onChange(false));

      expect(document.activeElement).toBe(input);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
    }
  });
});
