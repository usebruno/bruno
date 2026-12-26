import React, { useState } from 'react';
import { IconWorld, IconBolt, IconCirclesRelation, IconWifi } from '@tabler/icons';
import SegmentedControl from './index';

export default {
  title: 'Components/SegmentedControl',
  component: SegmentedControl,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: 'Picks one option from a small set where every choice should stay visible. Use Select when there are many options.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg'],
      description: 'Size of the segments'
    },
    variant: {
      control: 'inline-radio',
      options: ['solid', 'outlined'],
      description: 'Visual style: solid recessed track (default) or outlined container'
    },
    fullWidth: {
      control: 'boolean',
      description: 'Stretch the control to fill its container (equal-width segments)'
    },
    disabled: {
      control: 'boolean',
      description: 'Disable the whole control'
    },
    ariaLabel: {
      control: 'text',
      description: 'Accessible name for the group'
    }
  }
};

const requestTypes = [
  { value: 'http', label: 'HTTP', icon: <IconWorld size={15} strokeWidth={1.5} /> },
  { value: 'graphql', label: 'GraphQL', icon: <IconBolt size={15} strokeWidth={1.5} /> },
  { value: 'grpc', label: 'gRPC', icon: <IconCirclesRelation size={15} strokeWidth={1.5} /> },
  { value: 'ws', label: 'WebSocket', icon: <IconWifi size={15} strokeWidth={1.5} /> }
];

const items = requestTypes.map(({ value, label }) => ({ value, label }));

export const Default = {
  render: (args) => {
    const [value, setValue] = useState('http');
    return <SegmentedControl ariaLabel="Request type" {...args} value={value} onChange={setValue} items={items} />;
  }
};

export const Variants = {
  render: () => {
    const [value, setValue] = useState('http');
    return (
      <div className="flex flex-col items-start gap-4">
        <SegmentedControl ariaLabel="Solid" variant="solid" value={value} onChange={setValue} items={items} />
        <SegmentedControl ariaLabel="Outlined" variant="outlined" value={value} onChange={setValue} items={items} />
      </div>
    );
  }
};

export const Sizes = {
  render: () => {
    const [value, setValue] = useState('http');
    return (
      <div className="flex flex-col items-start gap-4">
        <SegmentedControl ariaLabel="Small" size="sm" value={value} onChange={setValue} items={items} />
        <SegmentedControl ariaLabel="Medium" size="md" value={value} onChange={setValue} items={items} />
        <SegmentedControl ariaLabel="Large" size="lg" value={value} onChange={setValue} items={items} />
      </div>
    );
  }
};

export const States = {
  render: () => {
    const [value, setValue] = useState('http');
    const withDisabledOption = items.map((item) => ({ ...item, disabled: item.value === 'grpc' }));
    return (
      <div className="flex flex-col items-start gap-4">
        <SegmentedControl ariaLabel="One option disabled" value={value} onChange={setValue} items={withDisabledOption} />
        <SegmentedControl ariaLabel="All options disabled" disabled value={value} onChange={setValue} items={items} />
      </div>
    );
  }
};

export const WithIcons = {
  render: (args) => {
    const [value, setValue] = useState('http');
    return <SegmentedControl ariaLabel="Request type" {...args} value={value} onChange={setValue} items={requestTypes} />;
  }
};

export const FullWidth = {
  args: { fullWidth: true },
  render: (args) => {
    const [value, setValue] = useState('http');
    return (
      <div style={{ width: 480 }}>
        <SegmentedControl ariaLabel="Request type" {...args} value={value} onChange={setValue} items={items} />
      </div>
    );
  }
};
