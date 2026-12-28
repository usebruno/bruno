import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import Radio from './index';

const theme = {
  colors: { text: { muted: '#838383' } },
  primary: { solid: '#D37F17' }
};

const renderRadio = (props = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <Radio id="all" name="mode" value="all" checked={false} onChange={() => {}} {...props} />
    </ThemeProvider>
  );

describe('Radio', () => {
  it('reflects the checked prop', () => {
    renderRadio({ checked: true });
    expect(screen.getByRole('radio')).toBeChecked();
  });

  it('forwards the change event when selected', async () => {
    const onChange = jest.fn();
    renderRadio({ onChange });

    await userEvent.setup().click(screen.getByRole('radio'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target).toBe(screen.getByRole('radio'));
  });

  it('does not call onChange when disabled', async () => {
    const onChange = jest.fn();
    renderRadio({ onChange, disabled: true });

    await userEvent.setup().click(screen.getByRole('radio'));

    expect(screen.getByRole('radio')).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses dataTestId on the input', () => {
    renderRadio({ dataTestId: 'mode-all' });
    expect(screen.getByTestId('mode-all')).toBe(screen.getByRole('radio'));
  });
});
