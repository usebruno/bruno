import React, { useState } from 'react';
import Checkbox from './index';

export default {
  title: 'Components/Checkbox',
  component: Checkbox,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'Turns one option on or off, or picks several from a list. Controlled: always pass `checked` and `onChange`.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'md', 'lg', 'xl'],
      description: 'The size of the checkbox'
    },
    checked: {
      control: 'boolean',
      description: 'Whether the checkbox is checked'
    },
    disabled: {
      control: 'boolean',
      description: 'Whether the checkbox is disabled'
    },
    indeterminate: {
      control: 'boolean',
      description: 'Tri-state "some, not all" visual, e.g. for a "select all" checkbox. Does not affect `checked`.'
    },
    label: {
      control: 'text',
      description: 'Optional label rendered next to the checkbox'
    },
    ariaLabel: {
      control: 'text',
      description: 'Accessible name when there is no visible label (e.g. icon-only checkboxes)'
    },
    ariaLabelledBy: {
      control: 'text',
      description: 'ID of an external element to use as the accessible name, instead of ariaLabel'
    },
    onChange: { action: 'changed' }
  }
};

const noop = () => {};

export const Default = {
  args: { label: 'Accept terms and conditions' },
  render: (args) => {
    const [checked, setChecked] = useState(false);
    return <Checkbox {...args} checked={checked} onChange={(e) => setChecked(e.target.checked)} />;
  }
};

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-6">
      <Checkbox size="sm" checked label="Small" onChange={noop} />
      <Checkbox size="md" checked label="Medium" onChange={noop} />
      <Checkbox size="lg" checked label="Large" onChange={noop} />
      <Checkbox size="xl" checked label="Extra Large" onChange={noop} />
    </div>
  )
};

export const States = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Checkbox label="Unchecked" onChange={noop} />
      <Checkbox label="Checked" checked onChange={noop} />
      <Checkbox label="Indeterminate" indeterminate onChange={noop} />
      <Checkbox label="Disabled unchecked" disabled onChange={noop} />
      <Checkbox label="Disabled checked" checked disabled onChange={noop} />
    </div>
  )
};

export const WithoutLabel = {
  args: { ariaLabel: 'Select row' },
  render: (args) => {
    const [checked, setChecked] = useState(true);
    return <Checkbox {...args} checked={checked} onChange={(e) => setChecked(e.target.checked)} />;
  }
};

export const SelectAll = {
  render: () => {
    const [items, setItems] = useState({ 'Item 1': true, 'Item 2': false, 'Item 3': false });
    const values = Object.values(items);
    const allSelected = values.every(Boolean);
    const toggleAll = (e) => setItems(Object.fromEntries(Object.keys(items).map((name) => [name, e.target.checked])));

    return (
      <div className="flex flex-col gap-2">
        <Checkbox
          label="Select all"
          checked={allSelected}
          indeterminate={!allSelected && values.some(Boolean)}
          onChange={toggleAll}
        />
        {Object.entries(items).map(([name, selected]) => (
          <Checkbox
            key={name}
            className="pl-5"
            label={name}
            checked={selected}
            onChange={(e) => setItems({ ...items, [name]: e.target.checked })}
          />
        ))}
      </div>
    );
  }
};
