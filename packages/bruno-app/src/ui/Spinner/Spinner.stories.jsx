import React from 'react';
import Spinner from './index';

export default {
  title: 'Components/Spinner',
  component: Spinner,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'Shows that something is loading. For a button that is busy, use the loading prop of Button.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'], description: 'Size of the icon: 14px, 16px (default) or 20px' },
    label: {
      control: 'text',
      description: 'Read by screen readers. Leave it out when nearby text already says what is loading.'
    },
    className: { control: false, description: 'Extra class, e.g. for spacing or color. The icon takes the text color by default.' }
  }
};

export const Default = { args: { label: 'Loading' } };

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-6">
      <Spinner size="sm" label="Small" />
      <Spinner size="md" label="Medium" />
      <Spinner size="lg" label="Large" />
    </div>
  )
};
