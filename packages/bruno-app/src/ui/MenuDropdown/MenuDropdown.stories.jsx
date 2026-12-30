import React, { useState } from 'react';
import { IconCopy, IconDownload, IconFolder, IconPencil, IconTrash } from '@tabler/icons';
import Button from 'ui/Button';
import MenuDropdown from './index';

export default {
  title: 'Components/MenuDropdown',
  component: MenuDropdown,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'A menu of actions that opens from a button, with keyboard navigation. Use Select to pick a form value, Popover for custom content, and Tooltip for a hint on hover.'
      },
      story: { inline: false, height: '300px' }
    }
  },
  tags: ['autodocs'],
  args: { placement: 'bottom-start' },
  argTypes: {
    items: { control: false, description: 'Menu items, either as a flat list or as groups of `{ name, options }`' },
    children: { control: false, description: 'The trigger element. It must forward its ref to a DOM node.' },
    placement: {
      control: 'select',
      options: ['bottom-start', 'bottom-end', 'top-start', 'top-end', 'left', 'right'],
      description: 'Where the menu opens relative to the trigger (default: bottom-end)'
    },
    disabled: { control: 'boolean', description: 'Keeps the menu from opening and shows the trigger as disabled' },
    selectedItemId: { control: false, description: 'Item to highlight, tick and focus when the menu opens' },
    activeItemIds: { control: false, description: 'Items to highlight without a tick' },
    showTickMark: { control: 'boolean', description: 'Shows a tick on the selected item (default: true)' },
    groupStyle: {
      control: 'inline-radio',
      options: ['action', 'select'],
      description: 'Look of grouped items: plain labels (default), or uppercase labels with indented items'
    },
    showGroupDividers: { control: 'boolean', description: 'Shows a divider between groups (default: true)' },
    submenuPlacement: {
      control: 'inline-radio',
      options: ['right', 'left'],
      description: 'Side on which submenus open (default: right)'
    },
    autoFocusFirstOption: { control: 'boolean', description: 'Focuses the first item when the menu opens (default: false)' },
    header: { control: false, description: 'Content above the items' },
    footer: { control: false, description: 'Content below the items' },
    opened: { control: false, description: 'Controls the open state. Leave unset to open on trigger click.' },
    onChange: { control: false, description: 'Called with the next open state when controlled by `opened`' }
  }
};

export const Default = {
  args: {
    items: [
      { id: 'rename', label: 'Rename' },
      { id: 'clone', label: 'Clone' },
      { id: 'delete', label: 'Delete' }
    ]
  },
  render: (args) => (
    <MenuDropdown {...args}>
      <Button variant="outline" color="secondary">Actions</Button>
    </MenuDropdown>
  )
};

export const Items = {
  ...Default,
  args: {
    items: [
      { id: 'edit-label', type: 'label', label: 'Edit' },
      { id: 'rename', label: 'Rename', leftSection: IconPencil, shortcut: 'F2' },
      { id: 'clone', label: 'Clone', leftSection: IconCopy, shortcut: '⌘D' },
      { id: 'export', label: 'Export', leftSection: IconDownload, disabled: true },
      { id: 'divider', type: 'divider' },
      { id: 'delete', label: 'Delete', leftSection: IconTrash }
    ]
  }
};

export const Selected = {
  render: (args) => {
    const [format, setFormat] = useState('json');
    const formats = { json: 'JSON', xml: 'XML', text: 'Text' };
    const items = Object.entries(formats).map(([id, label]) => ({ id, label, onClick: () => setFormat(id) }));
    return (
      <MenuDropdown {...args} items={items} selectedItemId={format}>
        <Button variant="outline" color="secondary">{formats[format]}</Button>
      </MenuDropdown>
    );
  }
};

export const Grouped = {
  ...Default,
  args: {
    groupStyle: 'select',
    items: [
      { name: 'Form', options: [{ id: 'multipart', label: 'Multipart Form' }, { id: 'urlencoded', label: 'Form URL Encoded' }] },
      { name: 'Raw', options: [{ id: 'json', label: 'JSON' }, { id: 'xml', label: 'XML' }] }
    ]
  }
};

export const Submenu = {
  ...Default,
  args: {
    items: [
      { id: 'rename', label: 'Rename', leftSection: IconPencil },
      {
        id: 'move',
        label: 'Move to',
        leftSection: IconFolder,
        submenu: [{ id: 'auth', label: 'Auth' }, { id: 'users', label: 'Users' }]
      }
    ]
  }
};
