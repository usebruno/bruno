import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithWorkspaceSpecs } from 'components/OpenAPISyncTab/testUtils';
import OpenAPISyncHeader from './index';

const renderHeader = () => {
  const handlers = { onCheck: jest.fn(), onViewSpec: jest.fn(), onOpenSettings: jest.fn(), onOpenDisconnect: jest.fn() };
  renderWithWorkspaceSpecs(
    <OpenAPISyncHeader
      collection={{ uid: 'pets-api', pathname: '/ws/collections/pets-api' }}
      sourceUrl="https://example.com/openapi.json"
      syncStatus="in-sync"
      isLoading={false}
      {...handlers}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  return handlers;
};

describe('OpenAPISyncHeader', () => {
  it('keeps Check for updates, View spec and Edit connection settings enabled and calls their handlers', () => {
    const { onCheck, onViewSpec, onOpenSettings } = renderHeader();

    fireEvent.click(screen.getByTestId('openapi-sync-check-updates'));
    fireEvent.click(screen.getByRole('button', { name: 'View spec' }));
    fireEvent.click(screen.getByTestId('openapi-sync-header-menu-settings'));

    expect(onCheck).toHaveBeenCalled();
    expect(onViewSpec).toHaveBeenCalled();
    expect(onOpenSettings).toHaveBeenCalled();
  });
});
