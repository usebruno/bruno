import React, { useId, useState } from 'react';
import Radio from './index';

export default {
  title: 'Components/Radio',
  component: Radio,
  parameters: {
    layout: 'centered',
    docs: { description: { component: 'A single themed radio input. The caller renders the visible label and links it with a matching id and htmlFor.' } }
  },
  tags: ['autodocs'],
  argTypes: {
    checked: { control: 'boolean', description: 'Whether the radio is selected' },
    disabled: { control: 'boolean', description: 'Whether the radio is disabled' },
    onChange: { action: 'changed', description: 'Called with the native change event' }
  }
};

export const Default = {
  render: (args) => {
    const id = useId();
    const [value, setValue] = useState('all');
    return (
      <div className="flex flex-col gap-2">
        {['all', 'tagged'].map((option) => (
          <div key={option} className="flex items-center gap-2">
            <Radio
              {...args}
              id={`${id}-${option}`}
              name={id}
              value={option}
              checked={value === option}
              onChange={() => setValue(option)}
            />
            <label htmlFor={`${id}-${option}`}>{option === 'all' ? 'All requests' : 'Filter by tags'}</label>
          </div>
        ))}
      </div>
    );
  }
};

export const Disabled = { ...Default, args: { disabled: true } };
