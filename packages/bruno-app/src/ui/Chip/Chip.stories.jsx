import React, { useState } from 'react';
import { IconFile, IconTag } from '@tabler/icons';
import Chip from './index';

export default {
  title: 'Components/Chip',
  component: Chip,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component: 'A small item the user can click, select or remove, such as a tag or a filter. Use StatusBadge for a label they only read.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    children: { control: 'text', description: 'The label. Past 200px it is cut off with "…"' },
    variant: {
      control: 'inline-radio',
      options: ['outline', 'ghost'],
      description: 'Visual style (default: outline)'
    },
    size: { control: 'inline-radio', options: ['sm', 'md'], description: 'Height: 22px or 26px (default)' },
    selected: { control: 'boolean', description: 'Shows the chip as selected' },
    disabled: { control: 'boolean', description: 'Turns off clicking and removing' },
    leftSection: { control: false, description: 'Content before the label, such as an icon' },
    rightSection: { control: false, description: 'Content after the label, such as a count' },
    onClick: { action: 'click', control: false, description: 'Makes the chip clickable. Can be used together with `onRemove`' },
    onRemove: { control: false, description: 'Shows a remove button and runs when it is clicked' },
    removeButtonProps: { control: false, description: 'Extra props for the remove button. Its accessible name is "Remove" and the label' },
    title: { control: 'text', description: 'Text shown on hover (default: the label). Use an empty string to turn it off' },
    wrap: { control: 'boolean', description: 'Wraps long text onto new lines instead of cutting it off (default: false)' },
    className: { control: false, description: 'Extra class, e.g. for spacing' }
  }
};

export const Default = { args: { children: 'Login' } };

export const Variants = {
  render: () => (
    <div className="flex items-center gap-3">
      <Chip variant="outline" onClick={() => {}}>Outline</Chip>
      <Chip variant="ghost" onClick={() => {}}>Ghost</Chip>
    </div>
  )
};

export const Sizes = {
  render: () => (
    <div className="flex items-center gap-3">
      <Chip size="sm" onClick={() => {}}>Small</Chip>
      <Chip size="md" onClick={() => {}}>Medium</Chip>
    </div>
  )
};

export const States = {
  render: () => (
    <div className="flex flex-col gap-3">
      {['outline', 'ghost'].map((variant) => (
        <div key={variant} className="flex items-center gap-3">
          <Chip variant={variant} onClick={() => {}}>Normal</Chip>
          <Chip variant={variant} selected onClick={() => {}}>Selected</Chip>
          <Chip variant={variant} disabled onClick={() => {}}>Disabled</Chip>
        </div>
      ))}
    </div>
  )
};

export const Removable = {
  render: () => {
    const [tags, setTags] = useState(['smoke', 'login', 'a-very-long-tag-name-that-gets-cut-off']);
    const remove = (tag) => setTags(tags.filter((t) => t !== tag));

    return (
      <div className="flex items-center gap-2">
        {tags.map((tag) => (
          <Chip key={tag} leftSection={<IconTag size={14} />} onRemove={() => remove(tag)}>{tag}</Chip>
        ))}
        <Chip size="sm" leftSection={<IconFile size={12} />} onRemove={() => {}}>avatar.png</Chip>
      </div>
    );
  }
};

export const ClickableAndRemovable = {
  render: () => {
    const [selected, setSelected] = useState(false);

    return (
      <Chip selected={selected} onClick={() => setSelected(!selected)} onRemove={() => {}}>
        Click or remove
      </Chip>
    );
  }
};

export const Filters = {
  render: () => {
    const [active, setActive] = useState('All');
    const counts = { All: 12, Request: 8, OAuth: 4 };

    return (
      <div className="flex items-center gap-2">
        {Object.entries(counts).map(([name, count]) => (
          <Chip
            key={name}
            variant="ghost"
            selected={active === name}
            rightSection={count}
            onClick={() => setActive(name)}
          >
            {name}
          </Chip>
        ))}
      </div>
    );
  }
};
