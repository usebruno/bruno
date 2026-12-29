import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import BusyOverlay from './index';

const PageWithBusyOverlay = ({ isBusy, onCancel }) => (
  <ThemeProvider>
    <button type="button">Choose folders</button>
    {isBusy && <BusyOverlay onCancel={onCancel}>Searching payments…</BusyOverlay>}
  </ThemeProvider>
);

describe('BusyOverlay', () => {
  it('announces what is in progress as a status', () => {
    render(<PageWithBusyOverlay isBusy />);

    expect(screen.getByRole('status')).toHaveTextContent('Searching payments…');
  });

  it('shows no Cancel button when the work cannot be cancelled', () => {
    render(<PageWithBusyOverlay isBusy />);

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('puts focus on Cancel and cancels the work from it', () => {
    const onCancel = jest.fn();
    render(<PageWithBusyOverlay isBusy onCancel={onCancel} />);
    const cancelButton = screen.getByRole('button', { name: 'Cancel' });

    expect(cancelButton).toHaveFocus();

    fireEvent.click(cancelButton);

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('gives focus back to the control that had it once the work ends', async () => {
    const onCancel = jest.fn();
    const { rerender } = render(<PageWithBusyOverlay isBusy={false} onCancel={onCancel} />);
    const chooseFoldersButton = screen.getByRole('button', { name: 'Choose folders' });
    chooseFoldersButton.focus();

    rerender(<PageWithBusyOverlay isBusy onCancel={onCancel} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    rerender(<PageWithBusyOverlay isBusy={false} onCancel={onCancel} />);

    await waitFor(() => expect(chooseFoldersButton).toHaveFocus());
  });
});
