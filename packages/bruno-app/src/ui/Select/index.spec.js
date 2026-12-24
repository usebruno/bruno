import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import Popover from 'ui/Popover';
import Select from './index';

jest.mock('ui/Popover', () => jest.fn(() => null));

const renderSelect = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <Select data={['a', 'b']} value="a" onChange={jest.fn()} {...props} />
    </ThemeProvider>
  );

const lastPopoverProps = () => Popover.mock.calls[Popover.mock.calls.length - 1][0];

describe('Select popper options', () => {
  beforeEach(() => Popover.mockClear());

  it('registers only the sameWidth modifier and keeps the default strategy without fitToSpace', () => {
    renderSelect();

    expect(lastPopoverProps().popperOptions.modifiers.map((modifier) => modifier.name)).toEqual(['sameWidth']);
    expect(lastPopoverProps().popperOptions.strategy).toBeUndefined();
  });

  it('adds the fit modifiers and the fixed strategy with fitToSpace', () => {
    renderSelect({ fitToSpace: true });

    expect(lastPopoverProps().popperOptions.modifiers.map((modifier) => modifier.name)).toEqual([
      'sameWidth',
      'fitToSpace',
      'flip'
    ]);
    expect(lastPopoverProps().popperOptions.strategy).toBe('fixed');
  });

  it('keeps the dropdown attached next to the trigger', () => {
    renderSelect({ fitToSpace: true });

    expect(lastPopoverProps().appendTo).toBeUndefined();
  });

  it('gives the listbox a test id built from the select test id', () => {
    renderSelect({ 'data-testid': 'branch-select' });
    const { getByRole } = render(lastPopoverProps().children);

    expect(getByRole('listbox')).toHaveAttribute('data-testid', 'branch-select-listbox');
  });

  it('leaves the listbox without a test id when the select has none', () => {
    renderSelect();
    const { getByRole } = render(lastPopoverProps().children);

    expect(getByRole('listbox')).not.toHaveAttribute('data-testid');
  });
});

describe('Select scrolling while open', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = jest.fn();
    Popover.mockImplementation(({ icon, children }) => (
      <div>
        {icon}
        {children}
      </div>
    ));
  });

  afterEach(() => {
    Popover.mockImplementation(() => null);
    delete Element.prototype.scrollIntoView;
  });

  const openSelect = () => {
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true');
  };

  it.each([
    ['wheel', (target) => fireEvent.wheel(target)],
    ['touch swipe', (target) => fireEvent.touchMove(target)]
  ])('closes with fitToSpace on a %s outside the list', (name, scroll) => {
    renderSelect({ fitToSpace: true });
    openSelect();

    scroll(document.body);

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays open with fitToSpace when the list itself is scrolled', () => {
    renderSelect({ fitToSpace: true });
    openSelect();

    fireEvent.wheel(screen.getByRole('listbox'));

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true');
  });

  it('stays open with fitToSpace on a scroll over the padding around the list', () => {
    Popover.mockImplementation(({ icon, children, onCreate }) => (
      <>
        {icon}
        <div ref={(popper) => popper && onCreate?.({ popper })}>
          <span data-testid="popper-padding" />
          {children}
        </div>
      </>
    ));
    renderSelect({ fitToSpace: true });
    openSelect();

    fireEvent.wheel(screen.getByTestId('popper-padding'));

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true');
  });

  it('closes with fitToSpace even when the scrolled element stops the event from bubbling', () => {
    const outside = document.createElement('div');
    outside.addEventListener('wheel', (event) => event.stopPropagation());
    document.body.appendChild(outside);
    renderSelect({ fitToSpace: true });
    openSelect();

    fireEvent.wheel(outside);

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
    outside.remove();
  });

  it('stops listening for scrolls once the list closes', () => {
    const add = jest.spyOn(document, 'addEventListener');
    const remove = jest.spyOn(document, 'removeEventListener');
    renderSelect({ fitToSpace: true });
    openSelect();
    const added = add.mock.calls.filter(([type]) => type === 'wheel' || type === 'touchmove');

    fireEvent.click(screen.getByRole('combobox'));

    expect(added).toHaveLength(2);
    added.forEach(([type, listener, options]) => {
      expect(remove).toHaveBeenCalledWith(type, listener, options);
    });
    add.mockRestore();
    remove.mockRestore();
  });

  it('stays open on a scroll outside the list without fitToSpace', () => {
    renderSelect();
    openSelect();

    fireEvent.wheel(document.body);

    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true');
  });
});
