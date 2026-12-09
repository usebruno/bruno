import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { IconAlertCircle, IconAlertTriangle, IconInfoCircle } from '@tabler/icons';
import { ThemeProvider } from 'providers/Theme';
import Note from './index';

const renderNote = ({ tone = 'info', action, text = 'Bruno stopped searching early.' } = {}) => {
  const onDismiss = jest.fn();
  render(
    <ThemeProvider>
      <Note tone={tone} action={action} onDismiss={onDismiss}>
        {text}
      </Note>
      <button type="button">Next control</button>
    </ThemeProvider>
  );
  return { onDismiss };
};

const note = () => screen.getByTestId('open-collection-note');

describe('Note', () => {
  beforeAll(() => {
    Element.prototype.checkVisibility = () => true;
  });

  afterAll(() => {
    delete Element.prototype.checkVisibility;
  });

  it('announces its text as a status', () => {
    renderNote({ text: 'payments isn’t a Bruno collection.' });

    expect(screen.getByRole('status')).toHaveTextContent('payments isn’t a Bruno collection.');
  });

  it.each([
    { tone: 'info', iconName: 'IconInfoCircle', Icon: IconInfoCircle },
    { tone: 'warning', iconName: 'IconAlertTriangle', Icon: IconAlertTriangle },
    { tone: 'danger', iconName: 'IconAlertCircle', Icon: IconAlertCircle }
  ])('shows $iconName when the tone is $tone', ({ tone, Icon }) => {
    renderNote({ tone });
    const { container: expectedIcon } = render(<Icon />);

    expect(note().querySelector('.note-icon').innerHTML).toBe(expectedIcon.querySelector('svg').innerHTML);
  });

  it('shows its action as a button and runs it when pressed', () => {
    const importFile = jest.fn();
    renderNote({ action: { label: 'Import it', onClick: importFile } });

    fireEvent.click(screen.getByRole('button', { name: 'Import it' }));

    expect(importFile).toHaveBeenCalledTimes(1);
  });

  it('shows no action button when it has no action', () => {
    renderNote();

    expect(screen.queryByTestId('open-collection-note-action')).not.toBeInTheDocument();
  });

  it('calls onDismiss from Dismiss and moves focus to the next control', () => {
    const { onDismiss } = renderNote();
    const dismissButton = screen.getByRole('button', { name: 'Dismiss' });
    dismissButton.focus();

    fireEvent.click(dismissButton);

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Next control' })).toHaveFocus();
  });
});
