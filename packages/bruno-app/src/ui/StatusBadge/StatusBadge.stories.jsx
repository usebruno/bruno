import React from 'react';
import { IconCheck } from '@tabler/icons';
import StatusBadge from './index';

const STATUSES = ['muted', 'info', 'success', 'warning', 'danger'];

export default {
  title: 'Indicators/StatusBadge',
  component: StatusBadge,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'A small label for the state of something, such as Beta or Default. Use CountBadge for numbers.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    children: { control: 'text', description: 'The label' },
    status: { control: 'select', options: STATUSES, description: 'Sets the color (default: muted)' },
    variant: {
      control: 'inline-radio',
      options: ['light', 'filled', 'outline', 'ghost'],
      description: 'Visual style (default: light)'
    },
    size: { control: 'inline-radio', options: ['xs', 'sm', 'md'], description: 'Text size: 9px, 10px (default) or 11px' },
    radius: {
      control: 'select',
      options: ['sm', 'base', 'md', 'lg', 'xl', 'full'],
      description: 'Corner radius: a theme key, `full` for a pill, or any CSS value (default: sm)'
    },
    leftSection: { control: false, description: 'Content before the label, such as an icon' },
    rightSection: { control: false, description: 'Content after the label, such as a help icon' },
    className: { control: false, description: 'Extra class, e.g. for spacing' }
  }
};

export const Default = { args: { children: 'Beta', status: 'info' } };

export const Variants = {
  render: () => (
    <div className="flex flex-col gap-3">
      {['light', 'filled', 'outline', 'ghost'].map((variant) => (
        <div key={variant} className="flex gap-3">
          {STATUSES.map((status) => (
            <StatusBadge key={status} variant={variant} status={status}>{status}</StatusBadge>
          ))}
        </div>
      ))}
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-3">
      <StatusBadge size="xs">Extra small</StatusBadge>
      <StatusBadge size="sm">Small</StatusBadge>
      <StatusBadge size="md">Medium</StatusBadge>
    </div>
  )
};

export const WithIcon = {
  args: { children: 'Applied', status: 'success', size: 'md', leftSection: <IconCheck size={12} /> }
};
