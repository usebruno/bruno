import React, { useState } from 'react';
import { IconClock, IconSearch } from '@tabler/icons';
import Input from './index';

export default {
  title: 'Components/Input',
  component: Input,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'A single-line text field with an optional label, description and error. Use MaskedInput for passwords and tokens.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    label: { control: 'text', description: 'Label above the input' },
    description: { control: 'text', description: 'Helper text below the input. An error message replaces it.' },
    error: {
      control: 'text',
      description: 'A string shows the message below the input. Any other truthy value only marks the input invalid.'
    },
    required: { control: 'boolean', description: 'Marks the label and the input as required' },
    variant: {
      control: 'inline-radio',
      options: ['default', 'ghost'],
      description: 'Visual style. Use ghost for borderless inputs in table cells.'
    },
    size: {
      control: 'inline-radio',
      options: ['xs', 'sm', 'md', 'lg'],
      description: 'Height of the input: 24px, 28px, 34px (default) or 40px'
    },
    type: { control: 'select', options: ['text', 'number', 'email', 'url'], description: 'Native input type' },
    fullWidth: { control: 'boolean', description: 'Stretch the input to fill its container' },
    disabled: { control: 'boolean' },
    readOnly: { control: 'boolean' },
    leftSection: { control: false, description: 'Content before the text, such as an icon' },
    rightSection: { control: false, description: 'Content after the text, such as a unit' },
    value: { control: false },
    onChange: { control: false, description: 'Called with the native change event' }
  }
};

export const Default = {
  args: { placeholder: 'Collection name' },
  render: (args) => {
    const [value, setValue] = useState('');
    return <Input {...args} value={value} onChange={(e) => setValue(e.target.value)} />;
  }
};

export const Variants = {
  render: () => (
    <div className="flex flex-col gap-4 max-w-xs">
      <Input label="Default" placeholder="Header name" />
      <Input label="Ghost" description="No border or padding, for table cells" variant="ghost" placeholder="Header name" />
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex flex-col gap-4 max-w-xs">
      <Input size="xs" placeholder="Extra small" />
      <Input size="sm" placeholder="Small" />
      <Input size="md" placeholder="Medium" />
      <Input size="lg" placeholder="Large" />
    </div>
  )
};

export const States = {
  render: () => (
    <div className="flex flex-col gap-4 max-w-xs">
      <Input label="Error" error="Name is required" />
      <Input label="Read only" readOnly defaultValue="orders-api" />
      <Input label="Disabled" disabled defaultValue="orders-api" />
    </div>
  )
};

export const WithField = {
  args: {
    label: 'Collection name',
    description: 'Used as the folder name on disk',
    required: true
  },
  render: (args) => {
    const [value, setValue] = useState('');
    return <Input {...args} value={value} onChange={(e) => setValue(e.target.value)} />;
  }
};

export const WithIcons = {
  render: () => (
    <div className="flex flex-col gap-4 max-w-xs">
      <Input label="Left icon" leftSection={<IconSearch />} placeholder="Search" />
      <Input label="Right text" rightSection="ms" defaultValue="1500" />
      <Input label="Both sides" leftSection={<IconClock />} rightSection="ms" defaultValue="1500" />
    </div>
  )
};
