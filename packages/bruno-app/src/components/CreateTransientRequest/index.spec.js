import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import CreateTransientRequest from './index';

const mockCreateRequest = jest.fn();

jest.mock('hooks/useCreateTransientRequest', () => () => ({
  collection: { uid: 'c1' },
  collectionPresets: { requestType: 'http' },
  createRequest: mockCreateRequest
}));

const trigger = () => screen.getByRole('button', { name: 'New Transient Request' });

describe('CreateTransientRequest', () => {
  beforeEach(() => {
    render(
      <ThemeProvider theme={themes.light}>
        <CreateTransientRequest collectionUid="c1" />
      </ThemeProvider>
    );
  });

  it('creates the preset request type on left click without opening the menu', async () => {
    await userEvent.setup().click(trigger());

    expect(mockCreateRequest).toHaveBeenCalledTimes(1);
    expect(mockCreateRequest).toHaveBeenCalledWith('http');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it.each([
    ['HTTP', 'http'],
    ['GraphQL', 'graphql'],
    ['gRPC', 'grpc'],
    ['WebSocket', 'ws']
  ])('creates a %s request from the right-click menu', async (label, type) => {
    fireEvent.contextMenu(trigger());
    await userEvent.setup().click(await screen.findByRole('menuitem', { name: label }));

    expect(mockCreateRequest).toHaveBeenCalledTimes(1);
    expect(mockCreateRequest).toHaveBeenCalledWith(type);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('closes the open menu on left click', async () => {
    fireEvent.contextMenu(trigger());
    await screen.findByRole('menu');
    await userEvent.setup().click(trigger());

    expect(mockCreateRequest).toHaveBeenCalledWith('http');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });
});
