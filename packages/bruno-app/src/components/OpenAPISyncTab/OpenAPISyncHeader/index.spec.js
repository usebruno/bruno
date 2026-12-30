import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithWorkspaceSpecs } from 'components/OpenAPISyncTab/testUtils';
import OpenAPISyncHeader from './index';

const renderHeader = (isSourceApproved) => {
  const handlers = { onCheck: jest.fn(), onViewSpec: jest.fn(), onOpenSettings: jest.fn(), onOpenDisconnect: jest.fn() };
  renderWithWorkspaceSpecs(
    <OpenAPISyncHeader
      collection={{ uid: 'pets-api', pathname: '/ws/collections/pets-api' }}
      sourceUrl="https://example.com/openapi.json"
      syncStatus="in-sync"
      isLoading={false}
      isSourceApproved={isSourceApproved}
      {...handlers}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  return handlers;
};

describe('OpenAPISyncHeader', () => {
  it('keeps every control that reads the source unavailable until the source is approved', () => {
    const { onOpenSettings } = renderHeader(false);

    expect(screen.getByTestId('openapi-sync-check-updates')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'View spec' })).toBeDisabled();
    const settings = screen.getByTestId('openapi-sync-header-menu-settings');
    expect(settings).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(settings);
    expect(onOpenSettings).not.toHaveBeenCalled();
    expect(screen.getByTestId('openapi-sync-header-menu-disconnect')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('enables them once the source is approved', () => {
    const { onOpenSettings } = renderHeader(true);

    expect(screen.getByTestId('openapi-sync-check-updates')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'View spec' })).toBeEnabled();
    fireEvent.click(screen.getByTestId('openapi-sync-header-menu-settings'));
    expect(onOpenSettings).toHaveBeenCalled();
  });
});
