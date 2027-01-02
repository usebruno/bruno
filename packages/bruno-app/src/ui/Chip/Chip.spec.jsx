import '@testing-library/jest-dom';
import React, { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import Chip from './index';

const renderChip = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <Chip data-testid="chip" {...props}>{props.children ?? 'smoke'}</Chip>
    </ThemeProvider>
  );

const getChip = () => screen.getByTestId('chip');

describe('Chip', () => {
  it('is plain text when it has no action', () => {
    renderChip();
    expect(getChip()).toHaveTextContent('smoke');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('uses the md height by default and a smaller one for sm', () => {
    const { unmount } = renderChip();
    expect(getChip()).toHaveStyle({ height: '26px' });
    unmount();
    renderChip({ size: 'sm' });
    expect(getChip()).toHaveStyle({ height: '22px' });
  });

  it('shows the full label on hover, for text that is cut off', () => {
    renderChip();
    expect(screen.getByText('smoke')).toHaveAttribute('title', 'smoke');
  });

  it('can change or turn off the hover text', () => {
    const { unmount } = renderChip({ title: 'Smoke tests' });
    expect(screen.getByText('smoke')).toHaveAttribute('title', 'Smoke tests');
    unmount();
    renderChip({ title: '' });
    expect(screen.getByText('smoke')).not.toHaveAttribute('title');
  });

  it('grows with its text when wrap is set', () => {
    renderChip({ wrap: true });
    expect(getChip()).toHaveStyle({ height: 'auto', minHeight: '26px' });
  });

  it('renders both sections', () => {
    renderChip({ leftSection: <i data-testid="icon" />, rightSection: 4 });
    expect(screen.getByTestId('icon')).toBeInTheDocument();
    expect(getChip()).toHaveTextContent('smoke4');
  });

  it('shows a count of zero but skips empty sections', () => {
    const { container } = renderChip({ leftSection: false, rightSection: 0 });
    expect(getChip()).toHaveTextContent('smoke0');
    expect(container.querySelectorAll('.chip-section')).toHaveLength(1);
  });

  it('passes the ref, className and other props to the chip', () => {
    const ref = createRef();
    renderChip({ ref, 'className': 'ml-2', 'aria-haspopup': 'menu', 'onClick': jest.fn() });
    expect(ref.current).toBe(getChip());
    expect(getChip()).toHaveClass('ml-2');
    expect(getChip()).toHaveAttribute('aria-haspopup', 'menu');
  });

  describe('clickable', () => {
    it('is a button that works with mouse and keyboard', async () => {
      const onClick = jest.fn();
      renderChip({ onClick });
      const chip = screen.getByRole('button', { name: 'smoke' });

      await userEvent.click(chip);
      expect(chip).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(onClick).toHaveBeenCalledTimes(2);
    });

    it('announces selected only when it is set', () => {
      const { unmount } = renderChip({ onClick: jest.fn() });
      expect(getChip()).not.toHaveAttribute('aria-pressed');
      unmount();
      renderChip({ onClick: jest.fn(), selected: false });
      expect(getChip()).toHaveAttribute('aria-pressed', 'false');
    });

    it('does nothing when disabled', async () => {
      const onClick = jest.fn();
      renderChip({ onClick, disabled: true });
      await userEvent.click(getChip());
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe('removable', () => {
    it('has a remove button that works with the keyboard', async () => {
      const onRemove = jest.fn();
      renderChip({ onRemove });

      await userEvent.tab();
      expect(screen.getByRole('button', { name: 'Remove smoke' })).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(onRemove).toHaveBeenCalledTimes(1);
    });

    it('passes extra props to the remove button', () => {
      renderChip({ onRemove: jest.fn(), removeButtonProps: { 'aria-label': 'Remove file', 'data-testid': 'custom' } });
      expect(screen.getByTestId('custom')).toHaveAccessibleName('Remove file');
    });

    it('cannot be removed when disabled', () => {
      renderChip({ onRemove: jest.fn(), disabled: true });
      expect(screen.getByTestId('chip-remove')).toBeDisabled();
    });
  });

  describe('clickable and removable', () => {
    it('runs only the action that is used', async () => {
      const onClick = jest.fn();
      const onRemove = jest.fn();
      renderChip({ onClick, onRemove });

      await userEvent.click(screen.getByRole('button', { name: 'smoke' }));
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onRemove).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: 'Remove smoke' }));
      expect(onRemove).toHaveBeenCalledTimes(1);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('reaches both actions with Tab and never nests the buttons', async () => {
      renderChip({ onClick: jest.fn(), onRemove: jest.fn(), selected: true });
      const [action, remove] = screen.getAllByRole('button');
      expect(action).not.toContainElement(remove);
      expect(action).toHaveAttribute('aria-pressed', 'true');

      await userEvent.tab();
      expect(action).toHaveFocus();
      await userEvent.tab();
      expect(remove).toHaveFocus();
    });

    it('disables both actions', () => {
      renderChip({ onClick: jest.fn(), onRemove: jest.fn(), disabled: true });
      screen.getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
    });
  });
});
