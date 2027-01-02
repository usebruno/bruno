import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import WSRequestBodyMode from './index';

describe('WSRequestBodyMode', () => {
  it('marks the current mode and reports the chosen one', async () => {
    const user = userEvent.setup();
    const onModeChange = jest.fn();
    render(
      <ThemeProvider theme={themes.light}>
        <WSRequestBodyMode mode="json" onModeChange={onModeChange} />
      </ThemeProvider>
    );

    await user.click(screen.getByTestId('ws-body-mode-label'));
    expect(await screen.findByTestId('ws-body-mode-item-json')).toHaveAttribute('aria-current', 'true');
    await user.click(screen.getByTestId('ws-body-mode-item-xml'));

    expect(onModeChange).toHaveBeenCalledTimes(1);
    expect(onModeChange).toHaveBeenCalledWith('xml');
  });
});
