import React, { useState } from 'react';
import Button from 'ui/Button';
import Checkbox from 'ui/Checkbox';
import Popover from './index';

export default {
  title: 'Components/Popover',
  component: Popover,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component:
          'A click-opened panel for custom content, such as a color picker, filters or a small form. Use MenuDropdown for a list of actions, Select to pick a value, and Tooltip for a hint on hover.'
      },
      story: { inline: false, height: '260px' }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    icon: { control: false, description: 'The trigger element. It must forward its ref to a DOM node.' },
    children: { control: false, description: 'The panel content' },
    placement: {
      control: 'select',
      options: ['bottom-start', 'bottom-end', 'top-start', 'top-end', 'left', 'right'],
      description: 'Where the panel opens relative to the trigger (default: bottom-end)'
    },
    visible: { control: false, description: 'Controls the open state. Leave unset to open on trigger click.' },
    disabled: { control: 'boolean', description: 'Keeps the panel from opening. Disable the trigger too, so it looks and behaves disabled.' },
    noPadding: { control: 'boolean', description: 'Removes the panel padding' },
    sameWidth: { control: 'boolean', description: 'Matches the panel width to the trigger' },
    hideOnReferenceClip: { control: 'boolean', description: 'Hides the panel when its trigger scrolls out of view' },
    appendTo: { control: false, description: 'Where the panel is mounted (default: beside the trigger)' },
    onCreate: { control: false, description: 'Receives the Tippy instance, whose hide() closes the panel' },
    onClickOutside: { action: 'clicked outside', description: 'Called on an outside click; close the panel here when controlled' }
  }
};

export const Default = {
  args: {
    placement: 'bottom-start',
    children: <div className="p-2">Any content can go here.</div>
  },
  render: (args) => (
    <Popover
      {...args}
      icon={<Button variant="outline" color="secondary" disabled={args.disabled}>Details</Button>}
    />
  )
};

export const Filters = {
  render: (args) => {
    const [methods, setMethods] = useState({ GET: true, POST: true, DELETE: false });
    return (
      <Popover {...args} placement="bottom-start" icon={<Button variant="outline" color="secondary">Methods</Button>}>
        <div className="flex flex-col gap-2 p-2">
          {Object.entries(methods).map(([method, enabled]) => (
            <Checkbox
              key={method}
              label={method}
              checked={enabled}
              onChange={(e) => setMethods({ ...methods, [method]: e.target.checked })}
            />
          ))}
        </div>
      </Popover>
    );
  }
};

export const Controlled = {
  render: (args) => {
    const [open, setOpen] = useState(false);
    return (
      <Popover
        {...args}
        placement="bottom-start"
        visible={open}
        onClickOutside={() => setOpen(false)}
        icon={<Button variant="outline" color="secondary" onClick={() => setOpen(!open)}>Rename</Button>}
      >
        <div className="flex flex-col gap-2 p-2">
          <span>Rename this item?</span>
          <Button size="sm" onClick={() => setOpen(false)}>Done</Button>
        </div>
      </Popover>
    );
  }
};

export const SameWidth = {
  args: { ...Default.args, sameWidth: true },
  render: (args) => (
    <Popover
      {...args}
      icon={<Button variant="outline" color="secondary" disabled={args.disabled}>A trigger with a longer label</Button>}
    />
  )
};

export const Disabled = { ...Default, args: { ...Default.args, disabled: true } };
