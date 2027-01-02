import React from 'react';
import Button from '../Button';
import Alert from './index';

const STATUSES = ['info', 'success', 'warning', 'danger', 'muted'];

export default {
  title: 'Indicators/Alert',
  component: Alert,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: 'A message that stays on the page, such as a warning or an error. Use a toast for one that disappears.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    children: { control: 'text', description: 'The message' },
    title: { control: 'text', description: 'A short heading above the message' },
    status: {
      control: 'select',
      options: STATUSES,
      description: 'Sets the color and the icon (default: info). `danger` is read out by screen readers straight away'
    },
    size: { control: 'inline-radio', options: ['sm', 'md'], description: 'Text size: 11px or 12px (default)' },
    icon: { control: false, description: 'Replaces the default icon. Use `false` to hide it' },
    actions: { control: false, description: 'Buttons beside the message' },
    onClose: { control: false, description: 'Shows a close button and runs when it is clicked' },
    className: { control: false, description: 'Extra class, e.g. for spacing or width' }
  }
};

export const Default = {
  args: { title: 'Developer mode is on', children: 'Scripts in this collection can access your files.' }
};

export const Statuses = {
  render: () => (
    <div className="flex flex-col gap-3">
      {STATUSES.map((status) => (
        <Alert key={status} status={status} title={status}>This is a message.</Alert>
      ))}
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Alert size="sm">Small, for side panels and tight spots.</Alert>
      <Alert size="md">Medium, for pages and modals.</Alert>
    </div>
  )
};

export const WithActions = {
  render: () => (
    <Alert
      status="warning"
      title="3 collections were skipped"
      actions={<Button size="xs" variant="outline" color="secondary">View details</Button>}
      onClose={() => {}}
    >
      Their config could not be read.
    </Alert>
  )
};
