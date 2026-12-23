import React, { useState } from 'react';
import MaskedInput from './index';

export default {
  title: 'Components/MaskedInput',
  component: MaskedInput,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'An Input for passwords, tokens and API keys, with a button to show or hide the value. Use MaskedTextfield for multi-line secrets.'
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
    size: {
      control: 'inline-radio',
      options: ['xs', 'sm', 'md', 'lg'],
      description: 'Height of the input: 24px, 28px, 34px (default) or 40px'
    },
    fullWidth: { control: 'boolean', description: 'Stretch the input to fill its container' },
    disabled: { control: 'boolean', description: 'Disables the input and hides the show/hide button' },
    visible: { control: false, description: 'Controls whether the value is shown. Leave unset to let the component manage it.' },
    onVisibilityChange: { control: false, description: 'Called with the next visibility' },
    value: { control: false },
    onChange: { control: false, description: 'Called with the native change event' }
  }
};

export const Default = {
  args: { label: 'API key' },
  render: (args) => {
    const [value, setValue] = useState('my-secret-key');
    return <MaskedInput {...args} value={value} onChange={(e) => setValue(e.target.value)} />;
  }
};

export const States = {
  render: () => {
    const [value, setValue] = useState('');
    return (
      <div className="flex flex-col gap-4 max-w-xs">
        <MaskedInput label="Error" error="Token is required" value={value} onChange={(e) => setValue(e.target.value)} />
        <MaskedInput label="Disabled" disabled value="my-secret-key" />
      </div>
    );
  }
};

export const ControlledVisibility = {
  args: { label: 'API key' },
  render: (args) => {
    const [value, setValue] = useState('my-secret-key');
    const [visible, setVisible] = useState(true);
    return (
      <MaskedInput
        {...args}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        visible={visible}
        onVisibilityChange={setVisible}
      />
    );
  }
};
