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

export const Large = { args: { color: '#3b82f6', size: 24 } };
