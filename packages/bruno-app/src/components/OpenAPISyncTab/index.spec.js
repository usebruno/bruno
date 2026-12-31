import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithWorkspaceSpecs } from 'components/OpenAPISyncTab/testUtils';
import useOpenAPISync from './hooks/useOpenAPISync';
import OpenAPISyncTab from './index';

jest.mock('./hooks/useOpenAPISync', () => ({ __esModule: true, default: jest.fn() }));

const SOURCE = 'https://example.com/openapi.json';
const collection = { uid: 'pets-api', pathname: '/ws/collections/pets-api', brunoConfig: { openapi: [{ sourceUrl: SOURCE }] } };

const PENDING = { status: 'pending', source: SOURCE, kind: 'url', isLocalOrPrivate: false };

const renderTab = (sourceState, overrides = {}, storeState = {}) => {
  const retrySourceState = jest.fn();
  const handleApproveSource = jest.fn().mockResolvedValue();
  const checkForUpdates = jest.fn();
  useOpenAPISync.mockReturnValue({
    sourceUrl: SOURCE,
    setSourceUrl: jest.fn(),
    sourceState,
    isSourceApproved: sourceState?.status === 'approved',
    isReviewingSource: false,
    isLoading: false,
    error: null,
    setError: jest.fn(),
    fileNotFound: false,
    handleApproveSource,
    checkForUpdates,
    retrySourceState,
    ...overrides
  });
  renderWithWorkspaceSpecs(<OpenAPISyncTab collection={collection} />, [], storeState);
  return { retrySourceState, handleApproveSource, checkForUpdates };
};

describe('OpenAPISyncTab source state', () => {
  it('shows an error with Retry, and no review or sync content, when the source state could not be read', () => {
    const { retrySourceState } = renderTab({ status: 'error' });

    expect(screen.getByText('Couldn’t read the sync source')).toBeInTheDocument();
    expect(screen.queryByTestId('openapi-sync-source-approval')).not.toBeInTheDocument();
    expect(screen.queryByTestId('openapi-sync-source-loading')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('openapi-sync-source-retry'));
    expect(retrySourceState).toHaveBeenCalled();
  });

  it('shows the review banner instead of the error once a read returns a pending source', () => {
    renderTab(PENDING);

    expect(screen.getByTestId('openapi-sync-source-approval')).toBeInTheDocument();
    expect(screen.queryByTestId('openapi-sync-source-retry')).not.toBeInTheDocument();
  });
});

describe('OpenAPISyncTab before the source is approved', () => {
  it('shows the review banner inside Overview with Disconnect and Review spec source', () => {
    renderTab(PENDING);

    const banner = screen.getByTestId('openapi-sync-source-approval');
    expect(banner).toHaveTextContent('Review and approve the OpenAPI spec source');
    expect(banner).toHaveTextContent('Bruno will check for updates from the spec source only after you approve it.');

    fireEvent.click(screen.getByTestId('openapi-sync-source-disconnect'));
    expect(screen.getByText('Disconnect Sync')).toBeInTheDocument();
  });

  it('approves only after the review modal is confirmed', async () => {
    const { handleApproveSource } = renderTab(PENDING);

    fireEvent.click(screen.getByTestId('openapi-sync-source-review'));
    expect(screen.getByTestId('openapi-sync-source-url')).toHaveTextContent(SOURCE);
    expect(handleApproveSource).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('openapi-sync-source-approve'));
    expect(handleApproveSource).toHaveBeenCalledWith({});
  });

  it('opens the review modal from Check for updates and View spec instead of reading the source', () => {
    const { checkForUpdates } = renderTab(PENDING);

    fireEvent.click(screen.getByTestId('openapi-sync-check-updates'));
    expect(screen.getByTestId('openapi-sync-source-review-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('openapi-sync-source-review-cancel'));

    fireEvent.click(screen.getByRole('button', { name: 'View spec' }));
    expect(screen.getByTestId('openapi-sync-source-review-modal')).toBeInTheDocument();
    expect(checkForUpdates).not.toHaveBeenCalled();
  });

  it.each(['collection-changes', 'spec-updates'])('shows Waiting for approval with Review spec source on %s', (activeTab) => {
    renderTab(PENDING, {}, { tabUiState: { [collection.uid]: { activeTab } } });

    expect(screen.getByTestId('openapi-sync-source-waiting')).toHaveTextContent('Waiting for approval');
    fireEvent.click(screen.getByTestId('openapi-sync-source-waiting-review'));
    expect(screen.getByTestId('openapi-sync-source-review-modal')).toBeInTheDocument();
  });

  it('shows – for Changed in Collection and Last Synced At until a spec is synced on this computer', () => {
    const teammateSynced = { ...collection, brunoConfig: { openapi: [{ sourceUrl: SOURCE, lastSyncDate: '2026-12-01T10:00:00.000Z' }] } };
    useOpenAPISync.mockReturnValue({
      sourceUrl: SOURCE, setSourceUrl: jest.fn(), sourceState: PENDING, isSourceApproved: false, isReviewingSource: false,
      isLoading: false, error: null, setError: jest.fn(), fileNotFound: false, collectionDrift: { noStoredSpec: true },
      handleApproveSource: jest.fn(), checkForUpdates: jest.fn(), retrySourceState: jest.fn()
    });
    renderWithWorkspaceSpecs(<OpenAPISyncTab collection={teammateSynced} />);

    expect(screen.getByTestId('openapi-sync-detail-last-synced-at')).toHaveTextContent('–');
    const changedCard = screen.getByText('Changed in Collection').closest('.summary-card');
    expect(changedCard).toHaveTextContent('–');
  });
});
