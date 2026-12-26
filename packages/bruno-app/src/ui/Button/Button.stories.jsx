import React from 'react';
import { IconPlus, IconSend, IconTrash } from '@tabler/icons';
import Button from './index';

export default {
  title: 'Components/Button',
  component: Button,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'Triggers an action. Use `filled` for the main action, `outline` for secondary ones, and `ghost` for low-emphasis ones such as Cancel.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['xs', 'sm', 'base', 'md', 'lg'],
      description: 'The size of the button'
    },
    variant: {
      control: 'select',
      options: ['filled', 'outline', 'ghost'],
      description: 'The visual style variant of the button'
    },
    color: {
      control: 'select',
      options: ['primary', 'secondary', 'success', 'warning', 'danger'],
      description: 'The color of the button'
    },
    fontWeight: {
      control: 'select',
      options: ['regular', 'medium'],
      description: 'Font weight (default: regular)'
    },
    rounded: {
      control: 'select',
      options: ['sm', 'base', 'md', 'lg', 'full'],
      description: 'Border radius style'
    },
    disabled: {
      control: 'boolean',
      description: 'Whether the button is disabled'
    },
    loading: {
      control: 'boolean',
      description: 'Whether the button is in loading state'
    },
    fullWidth: {
      control: 'boolean',
      description: 'Whether the button takes full width'
    },
    iconPosition: {
      control: 'select',
      options: ['left', 'right'],
      description: 'Position of the icon relative to text'
    },
    children: {
      control: 'text',
      description: 'Button text content'
    },
    onClick: { action: 'clicked' },
    onDoubleClick: { action: 'double-clicked' },
    onMouseEnter: { action: 'mouse-entered' },
    onMouseLeave: { action: 'mouse-left' }
  }
};

const VARIANTS = ['filled', 'outline', 'ghost'];
const COLORS = ['primary', 'secondary', 'success', 'warning', 'danger'];
const SIZES = ['xs', 'sm', 'base', 'md', 'lg'];

export const Default = {
  args: { children: 'Button' }
};

export const Variants = {
  render: () => (
    <div className="flex flex-col gap-4">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex gap-3">
          {COLORS.map((color) => (
            <Button key={color} variant={variant} color={color}>{color}</Button>
          ))}
        </div>
      ))}
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-3">
      {SIZES.map((size) => (
        <Button key={size} size={size}>{size}</Button>
      ))}
    </div>
  )
};

export const States = {
  render: () => (
    <div className="flex flex-col gap-4">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex gap-3">
          <Button variant={variant}>Enabled</Button>
          <Button variant={variant} disabled>Disabled</Button>
          <Button variant={variant} loading>Loading</Button>
        </div>
      ))}
    </div>
  )
};

export const WithIcons = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button icon={<IconPlus />}>Add</Button>
      <Button icon={<IconSend />} iconPosition="right">Send</Button>
      <Button icon={<IconTrash />} color="danger" aria-label="Delete" />
    </div>
  )
};

export const FullWidth = {
  args: { children: 'Continue', fullWidth: true },
  render: (args) => (
    <div style={{ width: 300 }}>
      <Button {...args} />
    </div>
  )
};
