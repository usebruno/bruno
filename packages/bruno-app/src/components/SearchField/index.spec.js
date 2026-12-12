import '@testing-library/jest-dom';
import React, { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import SearchField from './index';

const renderField = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <SearchField placeholder="Search collections" data-testid="search" {...props} />
    </ThemeProvider>
  );

describe('SearchField', () => {
  it('draws a 30px box with a 14px magnifier and small text for the value and the placeholder', () => {
    renderField();

    const input = screen.getByTestId('search');
    const style = getComputedStyle(input);
    expect(style.height).toBe('1.875rem');
    expect(style.paddingLeft).toBe('1.75rem');
    expect(style.fontSize).toBe(themes.light.font.size.sm);
    const icon = input.parentElement.querySelector('svg');
    expect(icon).toHaveAttribute('width', '14');
    expect(icon).toHaveAttribute('stroke-width', '1.5');
  });

  it('passes the value, placeholder and change handler to the input', () => {
    const onChange = jest.fn();
    renderField({ value: 'pay', onChange });

    const input = screen.getByTestId('search');
    expect(input).toHaveValue('pay');
    expect(input).toHaveAttribute('placeholder', 'Search collections');
    fireEvent.change(input, { target: { value: 'pays' } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('gives the ref to the input and shows extra controls inside the box', () => {
    const ref = createRef();
    renderField({ ref, children: <button type="button">clear</button> });

    expect(ref.current).toBe(screen.getByTestId('search'));
    expect(screen.getByTestId('search').parentElement).toContainElement(screen.getByRole('button', { name: 'clear' }));
  });
});
