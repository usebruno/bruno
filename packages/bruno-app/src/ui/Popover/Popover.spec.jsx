import '@testing-library/jest-dom';
import React, { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import Popover from './index';

const renderPopover = (props = {}) =>
  render(
    <ThemeProvider theme={themes.light}>
      <Popover icon={<button type="button">Filters</button>} {...props}>
        <input aria-label="Name" />
      </Popover>
      <button type="button">Outside</button>
    </ThemeProvider>
  );

const trigger = () => screen.getByRole('button', { name: 'Filters' });
const content = () => screen.queryByLabelText('Name');
const box = () => content().closest('.dropdown');

describe('Popover', () => {
  let user;

  beforeEach(() => {
    user = userEvent.setup();
  });

  describe('uncontrolled', () => {
    it('is closed until the trigger is clicked', async () => {
      renderPopover();
      expect(content()).not.toBeInTheDocument();

      await user.click(trigger());

      expect(content()).toBeInTheDocument();
    });

    it('stays open while its content is used', async () => {
      renderPopover();
      await user.click(trigger());

      await user.type(content(), 'prod');

      expect(content()).toHaveValue('prod');
    });

    it('closes on a second trigger click', async () => {
      renderPopover();
      await user.click(trigger());
      await user.click(trigger());

      await waitFor(() => expect(content()).not.toBeInTheDocument());
    });

    it('closes on an outside click', async () => {
      renderPopover();
      await user.click(trigger());
      await user.click(screen.getByRole('button', { name: 'Outside' }));

      await waitFor(() => expect(content()).not.toBeInTheDocument());
    });

    it('does not open when disabled', async () => {
      renderPopover({ disabled: true });
      await user.click(trigger());

      expect(content()).not.toBeInTheDocument();
    });

    it('exposes the instance through onCreate so the caller can close it', async () => {
      const instanceRef = createRef();
      renderPopover({ onCreate: (instance) => (instanceRef.current = instance) });
      await user.click(trigger());

      instanceRef.current.hide();

      await waitFor(() => expect(content()).not.toBeInTheDocument());
    });
  });

  describe('controlled by visible', () => {
    it('follows visible and ignores trigger clicks', async () => {
      renderPopover({ visible: false });
      await user.click(trigger());

      expect(content()).not.toBeInTheDocument();
    });

    it('reports outside clicks and leaves closing to the caller', async () => {
      const onClickOutside = jest.fn();
      renderPopover({ visible: true, onClickOutside });
      await waitFor(() => expect(content()).toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'Outside' }));

      expect(onClickOutside).toHaveBeenCalledTimes(1);
      expect(content()).toBeInTheDocument();
    });
  });

  it('renders beside the trigger by default and in appendTo when given', async () => {
    const { container, unmount } = renderPopover();
    await user.click(trigger());
    expect(container).toContainElement(content());
    unmount();

    const { container: nextContainer } = renderPopover({ appendTo: () => document.body });
    await user.click(trigger());
    expect(nextContainer).not.toContainElement(content());
  });

  it('drops the padding with noPadding', async () => {
    const { unmount } = renderPopover();
    await user.click(trigger());
    expect(box()).toHaveStyle({ padding: '0.25rem' });
    unmount();

    renderPopover({ noPadding: true });
    await user.click(trigger());
    expect(box()).toHaveStyle({ padding: '0px' });
  });

  it('marks the box for hiding when its reference is clipped', async () => {
    renderPopover({ hideOnReferenceClip: true });
    await user.click(trigger());

    expect(box()).toHaveClass('hide-on-reference-clipped');
  });

  it('forwards hover events on the box', async () => {
    const onMouseEnter = jest.fn();
    const onMouseLeave = jest.fn();
    renderPopover({ onMouseEnter, onMouseLeave });
    await user.click(trigger());

    fireEvent.mouseEnter(box());
    fireEvent.mouseLeave(box());

    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(onMouseLeave).toHaveBeenCalledTimes(1);
  });

  it('forwards the context-menu event on the box', async () => {
    const onContextMenu = jest.fn();
    renderPopover({ onContextMenu });
    await user.click(trigger());

    fireEvent.contextMenu(box());

    expect(onContextMenu).toHaveBeenCalledTimes(1);
  });
});
