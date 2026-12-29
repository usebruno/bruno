import Accordion from './index';

export default {
  title: 'Components/Accordion',
  component: Accordion,
  parameters: {
    layout: 'padded',
    docs: { description: { component: 'Stacked sections where at most one is open at a time. Each Accordion.Item needs a unique index.' } }
  },
  tags: ['autodocs'],
  argTypes: {
    defaultIndex: { control: 'number', description: 'Index of the item open on first render' },
    dataTestId: { control: 'text', description: 'Test id for the container' }
  }
};

export const Default = {
  args: { defaultIndex: 0 },
  render: (args) => (
    <Accordion {...args}>
      <Accordion.Item index={0}>
        <Accordion.Header>example.com</Accordion.Header>
        <Accordion.Content>Two cookies</Accordion.Content>
      </Accordion.Item>
      <Accordion.Item index={1}>
        <Accordion.Header>usebruno.com</Accordion.Header>
        <Accordion.Content>One cookie</Accordion.Content>
      </Accordion.Item>
    </Accordion>
  )
};

export const AllClosed = { ...Default, args: {} };
