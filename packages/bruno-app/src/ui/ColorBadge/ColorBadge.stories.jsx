import ColorBadge from './index';

export default {
  title: 'Components/ColorBadge',
  component: ColorBadge,
  parameters: {
    layout: 'centered',
    docs: { description: { component: 'A filled circle showing a user-picked color, such as an environment color. Transparent when no color is set.' } }
  },
  tags: ['autodocs'],
  argTypes: {
    color: { control: 'color', description: 'Any CSS color' },
    size: { control: 'number', description: 'Diameter in px, or a CSS length string' }
  }
};

export const Default = { args: { color: '#3b82f6' } };

export const Sizes = {
  render: (args) => (
    <div className="flex items-center gap-4">
      {[8, 10, 16, 24].map((size) => (
        <ColorBadge key={size} {...args} size={size} />
      ))}
    </div>
  ),
  args: { color: '#3b82f6' }
};
