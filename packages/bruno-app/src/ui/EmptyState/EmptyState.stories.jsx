import React from 'react';
import { IconFolder, IconSearch } from '@tabler/icons';
import Button from '../Button';
import EmptyState from './index';

export default {
  title: 'Components/EmptyState',
  component: EmptyState,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: 'Shown in place of a list or page that has nothing in it yet, or when a search finds nothing.'
      }
    }
  },
  tags: ['autodocs'],
  argTypes: {
    icon: { control: false, description: 'An icon above the title. It is resized to fit' },
    title: { control: 'text', description: 'What is missing' },
    description: { control: 'text', description: 'Why, or what to do next' },
    actions: { control: false, description: 'Buttons below the text' },
    size: { control: 'inline-radio', options: ['sm', 'md'], description: 'sm for panels and modals, md for pages (default)' },
    className: { control: false, description: 'Extra class, e.g. `h-full` to center it in a tall area' }
  }
};

export const Default = {
  args: {
    icon: <IconFolder strokeWidth={1.5} />,
    title: 'No collections yet',
    description: 'Create a collection or open one from your computer.'
  }
};

export const Sizes = {
  render: () => (
    <div className="flex flex-col gap-3">
      {['sm', 'md'].map((size) => (
        <EmptyState
          key={size}
          size={size}
          icon={<IconSearch strokeWidth={1.5} />}
          title="No results"
          description="Try a different search."
        />
      ))}
    </div>
  )
};

export const WithActions = {
  render: () => (
    <EmptyState
      icon={<IconFolder strokeWidth={1.5} />}
      title="No collections yet"
      description="Create a collection or open one from your computer."
      actions={(
        <>
          <Button size="sm">Create collection</Button>
          <Button size="sm" variant="outline" color="secondary">Open collection</Button>
        </>
      )}
    />
  )
};
