import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { IconFolder } from '@tabler/icons';
import { ThemeProvider } from 'providers/Theme';
import DropZone from './index';

const renderDropZone = ({ shortcut, isDragOver, dragHandlers } = {}) =>
  render(
    <ThemeProvider>
      <DropZone
        icon={IconFolder}
        title="Drop a collection folder"
        hint="Folders and files both work"
        shortcut={shortcut}
        isDragOver={isDragOver}
        dragHandlers={dragHandlers}
        data-testid="drop-zone"
      >
        or choose one
      </DropZone>
    </ThemeProvider>
  );

const dropZone = () => screen.getByTestId('drop-zone');

describe('DropZone', () => {
  it('shows its title, text and hint', () => {
    renderDropZone();

    expect(dropZone()).toHaveTextContent('Drop a collection folder');
    expect(dropZone()).toHaveTextContent('or choose one');
    expect(dropZone()).toHaveTextContent('Folders and files both work');
  });

  it('shows the shortcut when it is given one', () => {
    renderDropZone({ shortcut: '⌘⇧O' });

    expect(screen.getByTestId('drop-zone-shortcut')).toHaveTextContent('⌘⇧O');
  });

  it('leaves the shortcut out when it has none', () => {
    renderDropZone();

    expect(screen.queryByTestId('drop-zone-shortcut')).not.toBeInTheDocument();
  });

  it('is marked while files are dragged over it', () => {
    renderDropZone({ isDragOver: true });

    expect(dropZone()).toHaveClass('is-drag-over');
  });

  it('is not marked when nothing is dragged over it', () => {
    renderDropZone();

    expect(dropZone()).not.toHaveClass('is-drag-over');
  });

  it('passes the drag events to the handlers it is given', () => {
    const dragHandlers = { onDragEnter: jest.fn(), onDrop: jest.fn() };
    renderDropZone({ dragHandlers });

    fireEvent.dragEnter(dropZone());
    fireEvent.drop(dropZone());

    expect(dragHandlers.onDragEnter).toHaveBeenCalledTimes(1);
    expect(dragHandlers.onDrop).toHaveBeenCalledTimes(1);
  });
});
