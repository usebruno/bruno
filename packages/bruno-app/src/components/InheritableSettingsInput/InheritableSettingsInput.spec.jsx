import '@testing-library/jest-dom';
import React, { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import InheritableSettingsInput from './index';

const theme = {
  text: '#343434',
  textLink: '#1663bb',
  font: { size: { base: '0.8125rem', sm: '0.75rem', xs: '0.6875rem' } },
  colors: { text: { muted: '#838383', danger: '#d32f2f', subtext0: '#999', subtext2: '#777' } },
  border: { radius: { sm: '4px', base: '6px' }, border2: '#ccc' },
  infoTip: { bg: '#fff', border: '#e5e5e5', subtext: '#666666', boxShadow: 'none' },
  input: { border: '#ccc', bg: '#fff', focusBorder: '#888' }
};

const renderInherited = (props = {}) =>
  render(
    <ThemeProvider theme={theme}>
      <InheritableSettingsInput
        id="timeout"
        label="Timeout (ms)"
        value="inherit"
        inheritedValue={1000}
        sourceName="Preferences"
        sourceLinkLabel="Open Preferences"
        onSourceClick={() => {}}
        isInherited
        onValueChange={() => {}}
        onOverride={() => {}}
        onInherit={() => {}}
        {...props}
      />
      <button type="button">after</button>
    </ThemeProvider>
  );

describe('InheritableSettingsInput (inherited)', () => {
  it('disables the input and describes it as inherited from the source', () => {
    renderInherited();
    const input = screen.getByTestId('timeout-input');
    expect(input).toBeDisabled();
    expect(input).toHaveAccessibleDescription('Inherited from Preferences');
  });

  it('lets keyboard users reach and activate the source link inside the tooltip', async () => {
    const user = userEvent.setup();
    const onSourceClick = jest.fn();
    renderInherited({ onSourceClick });

    await user.tab();
    expect(screen.getByTestId('timeout-override')).toHaveFocus();
    expect(screen.queryByTestId('timeout-source')).not.toBeInTheDocument();

    await user.tab();
    expect(screen.getByTestId('timeout-inherited')).toHaveFocus();
    const source = await screen.findByTestId('timeout-source');

    await user.tab();
    expect(source).toHaveFocus();
    expect(screen.getByTestId('timeout-source')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(onSourceClick).toHaveBeenCalledTimes(1);

    await user.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
    await waitFor(() => expect(screen.queryByTestId('timeout-source')).not.toBeInTheDocument());
  });

  it('closes the tooltip on Escape', async () => {
    const user = userEvent.setup();
    renderInherited();

    await user.tab();
    await user.tab();
    await screen.findByTestId('timeout-source');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('timeout-source')).not.toBeInTheDocument());
  });
});

describe('InheritableSettingsInput (overridden)', () => {
  const ControlledInput = ({ onInherit, onValueChange }) => {
    const [value, setValue] = useState(5000);
    return (
      <ThemeProvider theme={theme}>
        <InheritableSettingsInput
          id="timeout"
          label="Timeout (ms)"
          value={value}
          inheritedValue={1000}
          sourceName="Preferences"
          sourceLinkLabel="Open Preferences"
          onSourceClick={() => {}}
          isInherited={false}
          onValueChange={(v) => {
            onValueChange(v);
            setValue(v);
          }}
          onOverride={() => {}}
          onInherit={onInherit}
        />
        <button type="button">after</button>
      </ThemeProvider>
    );
  };

  it('does not switch to inherit when the input is cleared, and resets to 0', async () => {
    const user = userEvent.setup();
    const onInherit = jest.fn();
    const onValueChange = jest.fn();
    render(<ControlledInput onInherit={onInherit} onValueChange={onValueChange} />);

    const input = screen.getByTestId('timeout-input');
    await user.clear(input);

    expect(onInherit).not.toHaveBeenCalled();
    expect(onValueChange).toHaveBeenLastCalledWith(0);
    expect(input).toHaveValue('0');
  });

  it('switches to inherit only when the Inherit button is clicked', async () => {
    const user = userEvent.setup();
    const onInherit = jest.fn();
    render(<ControlledInput onInherit={onInherit} onValueChange={() => {}} />);

    await user.click(screen.getByTestId('timeout-inherit'));
    expect(onInherit).toHaveBeenCalledTimes(1);
  });
});
