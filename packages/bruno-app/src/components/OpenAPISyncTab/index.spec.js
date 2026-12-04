import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithWorkspaceSpecs } from 'components/OpenAPISyncTab/testUtils';
import useOpenAPISync from './hooks/useOpenAPISync';
import OpenAPISyncTab from './index';

jest.mock('./hooks/useOpenAPISync', () => ({ __esModule: true, default: jest.fn() }));

const SOURCE = 'https://example.com/openapi.json';
const collection = { uid: 'pets-api', pathname: '/ws/collections/pets-api', brunoConfig: { openapi: [{ sourceUrl: SOURCE }] } };

const renderTab = (sourceState) => {
  const retrySourceState = jest.fn();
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
    handleApproveSource: jest.fn(),
    handleDismissSource: jest.fn(),
    retrySourceState
  });
  renderWithWorkspaceSpecs(<OpenAPISyncTab collection={collection} />);
  return { retrySourceState };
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
    renderTab({ status: 'pending', source: SOURCE, kind: 'url', isLocalOrPrivate: false });

    expect(screen.getByTestId('openapi-sync-source-approval')).toBeInTheDocument();
    expect(screen.queryByTestId('openapi-sync-source-retry')).not.toBeInTheDocument();
  });
});
