import React, { useState } from 'react';
import Button from 'ui/Button';
import Input from 'ui/Input';
import Modal from './index';

export default {
  title: 'Components/Modal',
  component: Modal,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'A dialog that blocks the page until it is closed, for short forms and confirmations. Use Popover for content that opens from a button and should not block the page.'
      },
      story: { inline: false, height: '320px' }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    title: { control: 'text', description: 'Text in the header' },
    children: { control: false, description: 'The modal content' },
    size: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl'],
      description: 'Minimum and maximum width: sm 300–500px, md 500–800px, lg 800–1140px, xl from 1140px'
    },
    confirmText: { control: 'text', description: 'Label of the confirm button (default: Save)' },
    cancelText: { control: 'text', description: 'Label of the cancel button (default: Cancel)' },
    confirmButtonColor: {
      control: 'select',
      options: ['primary', 'danger', 'warning', 'success', 'secondary'],
      description: 'Color of the confirm button. Use danger for actions that cannot be undone.'
    },
    confirmDisabled: { control: 'boolean', description: 'Disables the confirm button and Enter' },
    hideCancel: { control: 'boolean', description: 'Hides the cancel button' },
    hideClose: { control: 'boolean', description: 'Hides the close icon in the header' },
    hideFooter: { control: 'boolean', description: 'Hides the footer, for content that brings its own actions' },
    noPadding: { control: 'boolean', description: 'Removes the content padding' },
    disableCloseOnOutsideClick: { control: 'boolean', description: 'Keeps the modal open on a click outside it' },
    disableEscapeKey: { control: 'boolean', description: 'Keeps the modal open on Escape' },
    closeModalFadeTimeout: { control: 'number', description: 'Delay in ms before handleCancel runs, so the fade can finish (default: 500)' },
    footerLeft: { control: false, description: 'Content on the left of the footer, such as a third action' },
    customHeader: { control: false, description: 'Replaces the title' },
    handleConfirm: { control: false, description: 'Called by the confirm button and by Enter' },
    handleCancel: { control: false, description: 'Called with `{ type }` when the modal closes: icon, button, backdrop or esc' }
  }
};

export const Default = {
  args: { size: 'sm', title: 'Rename collection', confirmText: 'Rename' },
  render: (args) => {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open modal</Button>
        {open && (
          <Modal {...args} handleConfirm={() => setOpen(false)} handleCancel={() => setOpen(false)}>
            <Input label="Name" defaultValue="orders-api" />
          </Modal>
        )}
      </>
    );
  }
};

export const Sizes = {
  render: () => {
    const [size, setSize] = useState(null);
    return (
      <div className="flex gap-2">
        {['sm', 'md', 'lg', 'xl'].map((option) => (
          <Button key={option} variant="outline" color="secondary" onClick={() => setSize(option)}>
            {option}
          </Button>
        ))}
        {size && (
          <Modal size={size} title={`Size ${size}`} handleConfirm={() => setSize(null)} handleCancel={() => setSize(null)}>
            The width grows with the size and the window.
          </Modal>
        )}
      </div>
    );
  }
};

export const WithFooterLeft = {
  args: { size: 'sm', title: 'Unsaved changes' },
  render: (args) => {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Close request</Button>
        {open && (
          <Modal
            {...args}
            footerLeft={<Button color="danger" variant="ghost" onClick={() => setOpen(false)}>Don't save</Button>}
            handleConfirm={() => setOpen(false)}
            handleCancel={() => setOpen(false)}
          >
            Save your changes before closing?
          </Modal>
        )}
      </>
    );
  }
};
