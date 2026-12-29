import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import SelectionList from './index';

const renderList = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <SelectionList
        title="Collections"
        items={['a', 'b']}
        selectedItems={[]}
        onSelectAll={jest.fn()}
        onItemToggle={jest.fn()}
        getItemId={(item) => item}
        renderItemTitle={(item) => item}
        visibleRows={8}
        rowHeight={60}
        rowGap={4}
        {...props}
      />
    </ThemeProvider>
  );

const listStyle = () => getComputedStyle(screen.getByTestId('selection-list'));

describe('SelectionList height', () => {
  it('keeps the fixed list height by default', () => {
    renderList({ items: Array.from({ length: 20 }, (_, i) => `c${i}`) });

    expect(listStyle().maxHeight).toBe('508px');
  });

  it('fills the available height when fillHeight is set', () => {
    renderList({ fillHeight: true, items: Array.from({ length: 20 }, (_, i) => `c${i}`) });

    expect(listStyle().maxHeight).toBe('');
    expect(listStyle().minHeight).toBe('0');
    expect(listStyle().flex).toBe('1 1 auto');
  });
});

describe('SelectionList inline variant', () => {
  it('shows no heading and uses the shared search box with a lower-case placeholder', () => {
    renderList({ variant: 'inline', searchPlaceholder: 'Search collections' });

    expect(screen.queryByTestId('selection-heading')).toBeNull();
    const search = screen.getByTestId('selection-search-input');
    expect(search).toHaveAttribute('placeholder', 'Search collections');
    expect(getComputedStyle(search).height).toBe('1.875rem');
    expect(getComputedStyle(search).fontSize).toBe(themes.light.font.size.sm);
  });

  it('uses the shared checkbox for Select all and every row, showing a dash when some rows are ticked', () => {
    renderList({ variant: 'inline', selectedItems: ['a'] });

    const toggle = screen.getByTestId('selection-select-all-toggle');
    expect(toggle.tagName).toBe('DIV');
    expect(getComputedStyle(toggle).flexShrink).toBe('0');
    const selectAll = toggle.querySelector('input');
    expect(selectAll).toHaveClass('checkbox-input');
    expect(selectAll.indeterminate).toBe(true);
    screen.getAllByTestId('selection-item-checkbox').forEach((checkbox) => expect(checkbox).toHaveClass('checkbox-input'));
    expect(screen.getAllByTestId('selection-item-title').map((title) => title.textContent)).toEqual(['a', 'b']);
  });

  it('still ticks rows, ticks all and filters by search', () => {
    const onItemToggle = jest.fn();
    const onSelectAll = jest.fn();
    renderList({ variant: 'inline', onItemToggle, onSelectAll });

    fireEvent.click(screen.getAllByTestId('selection-item-checkbox')[1]);
    expect(onItemToggle).toHaveBeenCalledWith('b');
    fireEvent.click(screen.getByTestId('selection-select-all-toggle').querySelector('input'));
    expect(onSelectAll).toHaveBeenCalledWith(expect.objectContaining({ target: expect.anything() }), ['a', 'b']);
    fireEvent.change(screen.getByTestId('selection-search-input'), { target: { value: 'b' } });
    expect(screen.getAllByTestId('selection-item-title').map((title) => title.textContent)).toEqual(['b']);
  });

  it('keeps the heading, its search box and plain checkboxes by default', () => {
    renderList({ selectedItems: ['a'] });

    expect(screen.getByTestId('selection-heading')).toBeInTheDocument();
    expect(screen.getByTestId('selection-select-all-toggle').querySelector('input')).toHaveClass('checkbox');
    expect(screen.getByTestId('selection-select-all-toggle').querySelector('input')).not.toHaveClass('checkbox-input');
    expect(getComputedStyle(screen.getByTestId('selection-search-input')).height).not.toBe('1.875rem');
  });
});
