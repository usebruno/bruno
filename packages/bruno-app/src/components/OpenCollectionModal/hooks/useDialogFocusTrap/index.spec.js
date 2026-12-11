import { fireEvent, render, screen } from '@testing-library/react';
import useDialogFocusTrap from './index';

const Dialog = ({ onEscape }) => {
  const { attachDialog } = useDialogFocusTrap({ onEscape });
  return (
    <div ref={attachDialog} role="dialog" tabIndex={-1}>
      <button type="button">Inside</button>
    </div>
  );
};

const Page = ({ isDialogOpen, onEscape }) => (
  <>
    <button type="button">Open dialog</button>
    {isDialogOpen ? <Dialog onEscape={onEscape} /> : null}
  </>
);

const openDialogFromButton = (onEscape) => {
  const { rerender } = render(<Page isDialogOpen={false} onEscape={onEscape} />);
  screen.getByRole('button', { name: 'Open dialog' }).focus();
  rerender(<Page isDialogOpen onEscape={onEscape} />);
  return { rerenderWith: (nextOnEscape) => rerender(<Page isDialogOpen onEscape={nextOnEscape} />) };
};

describe('useDialogFocusTrap', () => {
  it('does not move focus out of the dialog when the parent re-renders with a new Escape handler', () => {
    const { rerenderWith } = openDialogFromButton(() => {});
    const insideButton = screen.getByRole('button', { name: 'Inside' });
    insideButton.focus();
    const onInsideBlur = jest.fn();
    insideButton.addEventListener('blur', onInsideBlur);

    rerenderWith(() => {});

    expect(onInsideBlur).not.toHaveBeenCalled();
    expect(insideButton).toHaveFocus();
  });

  it('calls the latest Escape handler after a re-render', () => {
    const firstOnEscape = jest.fn();
    const latestOnEscape = jest.fn();
    const { rerenderWith } = openDialogFromButton(firstOnEscape);

    rerenderWith(latestOnEscape);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Inside' }), { key: 'Escape' });

    expect(firstOnEscape).not.toHaveBeenCalled();
    expect(latestOnEscape).toHaveBeenCalledTimes(1);
  });
});
