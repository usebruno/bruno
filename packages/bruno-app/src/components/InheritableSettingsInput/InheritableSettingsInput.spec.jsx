import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import InheritableSettingsInput from './index';

const theme = {
  text: '#343434',
  textLink: '#1663bb',
  font: { size: { base: '0.8125rem', sm: '0.75rem', xs: '0.6875rem' } },
  colors: { text: { muted: '#838383', danger: '#d32f2f', subtext0: '#999', subtext2: '#777' } },
  border: { radius: { sm: '4px' }, border2: '#ccc' },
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
