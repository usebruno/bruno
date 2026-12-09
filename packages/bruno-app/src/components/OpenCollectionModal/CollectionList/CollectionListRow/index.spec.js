import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import CollectionListRow from './index';

const PAYMENTS_COLLECTION = { name: 'payments-api', path: '/Users/sam/projects/payments-api' };

const renderRow = ({ isOpen = false, isSelected = false } = {}) => {
  const handlers = {
    onToggle: jest.fn(),
    onOpen: jest.fn(),
    onSwitch: jest.fn(),
    onMoveFocus: jest.fn()
  };
  render(
    <ThemeProvider>
      <CollectionListRow
        collection={PAYMENTS_COLLECTION}
        homePath="/Users/sam"
        meta="Opened 2 days ago"
        isOpen={isOpen}
        isSelected={isSelected}
        isSelecting={false}
        testIdPrefix="recents"
        {...handlers}
      />
    </ThemeProvider>
  );
  return handlers;
};

const row = () => screen.getByTestId('recents-row');
const selectCheckbox = () => screen.getByRole('checkbox', { name: 'Select payments-api' });

describe('CollectionListRow', () => {
  it('shows the collection name, the folder it sits in and its meta', () => {
    renderRow();

    expect(screen.getByTestId('recents-row-name')).toHaveTextContent('payments-api');
    expect(screen.getByTestId('recents-row-path')).toHaveTextContent('~/projects');
    expect(screen.getByTestId('recents-row-meta')).toHaveTextContent('Opened 2 days ago');
  });

  it('keeps the full path of the collection in the path tooltip', () => {
    renderRow();

    expect(screen.getByTestId('recents-row-path')).toHaveAttribute('title', '/Users/sam/projects/payments-api');
  });

  it('asks the list to move focus down with ArrowDown and up with ArrowUp', () => {
    const { onMoveFocus } = renderRow();

    fireEvent.keyDown(selectCheckbox(), { key: 'ArrowDown' });
    fireEvent.keyDown(selectCheckbox(), { key: 'ArrowUp' });

    expect(onMoveFocus).toHaveBeenNthCalledWith(1, 1);
    expect(onMoveFocus).toHaveBeenNthCalledWith(2, -1);
  });

  it('keeps a Shift+click from selecting the row text, but not a plain click', () => {
    renderRow();

    const isShiftClickAllowed = fireEvent.mouseDown(row(), { shiftKey: true });
    const isPlainClickAllowed = fireEvent.mouseDown(row());

    expect(isShiftClickAllowed).toBe(false);
    expect(isPlainClickAllowed).toBe(true);
  });

  describe('for a collection that is not open', () => {
    it('shows a checkbox that follows whether the row is ticked', () => {
      renderRow({ isSelected: true });

      expect(selectCheckbox()).toBeChecked();
    });

    it('ticks the row when the row is clicked', () => {
      const { onToggle } = renderRow();

      fireEvent.click(row());

      expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('ticks the row with Space on its checkbox', () => {
      const { onToggle } = renderRow();

      fireEvent.keyDown(selectCheckbox(), { key: ' ' });

      expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('opens the collection with Enter on its checkbox', () => {
      const { onOpen, onToggle } = renderRow();

      fireEvent.keyDown(selectCheckbox(), { key: 'Enter' });

      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onToggle).not.toHaveBeenCalled();
    });

    it('opens the collection from its Open button without ticking the row', () => {
      const { onOpen, onToggle } = renderRow();

      fireEvent.click(screen.getByRole('button', { name: 'Open payments-api' }));

      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onToggle).not.toHaveBeenCalled();
    });

    it('does not tick the row when Space is pressed on its Open button', () => {
      const { onToggle } = renderRow();

      fireEvent.keyDown(screen.getByRole('button', { name: 'Open payments-api' }), { key: ' ' });

      expect(onToggle).not.toHaveBeenCalled();
    });
  });

  describe('for a collection that is already open', () => {
    it('shows no checkbox', () => {
      renderRow({ isOpen: true });

      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('switches to the collection from its Switch button', () => {
      const { onSwitch, onOpen } = renderRow({ isOpen: true });

      fireEvent.click(screen.getByRole('button', { name: 'Switch to payments-api' }));

      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('does nothing when the row is clicked', () => {
      const { onToggle, onSwitch } = renderRow({ isOpen: true });

      fireEvent.click(row());

      expect(onToggle).not.toHaveBeenCalled();
      expect(onSwitch).not.toHaveBeenCalled();
    });
  });
});
