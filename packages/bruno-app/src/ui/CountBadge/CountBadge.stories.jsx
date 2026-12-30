import React from 'react';
import CountBadge from './index';

export default {
  title: 'Indicators/CountBadge',
  component: CountBadge,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'A small badge for a number, such as unread items or files. Use StatusBadge for text labels.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    children: { control: 'text', description: 'The number' },
    variant: {
      control: 'inline-radio',
      options: ['default', 'danger', 'warning'],
      description: 'Color style (default: default)'
    },
    size: { control: 'inline-radio', options: ['sm', 'md'], description: 'Height: 16px (default) or 20px' },
    className: { control: false, description: 'Extra class, e.g. for spacing' }
  }
};

export const Default = { args: { children: 3 } };

export const Variants = {
  render: () => (
    <div className="flex items-center gap-3">
      <CountBadge>3</CountBadge>
      <CountBadge variant="danger">3</CountBadge>
      <CountBadge variant="warning">3</CountBadge>
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-3">
      <CountBadge size="sm">12</CountBadge>
      <CountBadge size="md">12</CountBadge>
    </div>
  )
};
