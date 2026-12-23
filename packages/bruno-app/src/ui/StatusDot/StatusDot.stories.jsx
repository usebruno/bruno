import StatusDot from './index';

export default {
  title: 'Components/StatusDot',
  component: StatusDot,
  parameters: {
    layout: 'centered',
    docs: { description: { component: 'A small superscript dot marking that a tab has content, or that its content has an error.' } }
  },
  tags: ['autodocs'],
  argTypes: {
    type: { control: 'select', options: ['default', 'error'], description: 'Whether the dot marks content or an error' },
    dataTestId: { control: 'text', description: 'Suffix for the test id: status-dot-<dataTestId>' }
  }
};

export const Default = { render: (args) => <span>Auth<StatusDot {...args} /></span> };

export const Variants = {
  render: () => (
    <div className="flex gap-6">
      <span>Content<StatusDot /></span>
      <span>Error<StatusDot type="error" /></span>
    </div>
  )
};
