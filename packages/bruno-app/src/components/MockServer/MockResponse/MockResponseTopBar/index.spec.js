import React from 'react';
import { render, screen } from '@testing-library/react';
import { useDispatch } from 'react-redux';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import MockResponseTopBar from './index';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn()
}));

const item = {
  uid: 'item-1',
  examples: [{ uid: 'example-1', name: 'Get pet', description: '' }]
};

const renderTopBar = (props = {}) => render(
  <ThemeProvider theme={themes.dark}>
    <MockResponseTopBar
      item={item}
      collection={{ uid: 'collection-1' }}
      exampleUid="example-1"
      editMode={false}
      onEditToggle={jest.fn()}
      onSave={jest.fn()}
      onCancel={jest.fn()}
      onDelete={jest.fn()}
      {...props}
    />
  </ThemeProvider>
);

describe('MockResponseTopBar', () => {
  beforeEach(() => {
    useDispatch.mockReturnValue(jest.fn());
  });

  it.each([false, true])('shows the example a response was copied from (edit mode: %s)', (editMode) => {
    renderTopBar({ editMode, origin: { type: 'opencollection', request: 'pets/get-pet.yml', example: 'Success' } });

    expect(screen.getByText('Copied from example: Success')).toBeInTheDocument();
  });

  it.each([
    ['no origin', undefined],
    ['an opencollection origin without an example', { type: 'opencollection', request: 'pets/get-pet.yml' }]
  ])('shows no copied-from line for %s', (_label, origin) => {
    renderTopBar({ origin });

    expect(screen.queryByText(/Copied from example/)).not.toBeInTheDocument();
  });
});
