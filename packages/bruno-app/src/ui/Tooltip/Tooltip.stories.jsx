import React from 'react';
import Tooltip from './index';

export default {
  title: 'Components/Tooltip',
  component: Tooltip,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'A short hint shown on hover or focus. Keep anything the user must read or act on out of it.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'rich'],
      description: 'Visual variant; both use the `theme.infoTip` surface, rich adds padding, link and inline-code styles'
    },
    content: { control: 'text', description: 'Tooltip body' },
    shortcut: { control: 'text', description: 'Keyboard shortcut shown muted after the content' },
    place: {
      control: 'select',
      options: ['top', 'bottom', 'left', 'right', 'top-start', 'top-end', 'bottom-start', 'bottom-end'],
      description: 'Placement relative to the anchor'
    },
    clickable: { control: 'boolean', description: 'Keeps the tooltip open while the pointer is on it, so links inside can be used' },
    maxWidth: { control: 'text', description: 'CSS max-width (default 240px, rich 320px)' }
  }
};

const Anchor = ({ children }) => (
  <button type="button" style={{ padding: '4px 10px', border: '1px solid currentColor', borderRadius: 4 }}>
    {children}
  </button>
);

export const Default = {
  render: (args) => (
    <Tooltip {...args}>
      <Anchor>Hover me</Anchor>
    </Tooltip>
  ),
  args: {
    content: 'Save',
    shortcut: 'Cmd + S',
    variant: 'default',
    place: 'top'
  }
};

const pathVariablesHint = (
  <>
    Path variables are added whenever the <code>:name</code> template is used. <a href="#">Learn more</a>
  </>
);

export const Variants = {
  render: () => (
    <div className="flex" style={{ gap: 220, padding: '72px 24px 24px' }}>
      <Tooltip isOpen variant="default" content="Save" shortcut="Cmd + S">
        <Anchor>default</Anchor>
      </Tooltip>
      <Tooltip isOpen variant="rich" content={pathVariablesHint}>
        <Anchor>rich</Anchor>
      </Tooltip>
    </div>
  )
};

export const Interactive = {
  args: { variant: 'rich', clickable: true, content: pathVariablesHint },
  argTypes: { content: { control: false } },
  render: (args) => (
    <Tooltip {...args}>
      <Anchor>Hover me, then the link</Anchor>
    </Tooltip>
  )
};
