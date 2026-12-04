import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import DeleteMockResponseModal from './index';
import { deleteMockResponse } from 'providers/ReduxStore/slices/mock-server/index';
import { removeMockResponseEditor } from 'providers/ReduxStore/slices/collections';
import { closeTabs } from 'providers/ReduxStore/slices/tabs';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn()
}));

jest.mock('react-hot-toast', () => ({
  error: jest.fn(),
  success: jest.fn()
}));

jest.mock('components/Portal', () => ({ children }) => <div>{children}</div>);

jest.mock('providers/ReduxStore/slices/mock-server/index', () => ({
  deleteMockResponse: jest.fn((payload) => ({ type: 'delete-response', payload }))
}));

jest.mock('providers/ReduxStore/slices/collections', () => ({
  removeMockResponseEditor: jest.fn((payload) => ({ type: 'remove-editor', payload }))
}));

jest.mock('providers/ReduxStore/slices/tabs', () => ({
  closeTabs: jest.fn((payload) => ({ type: 'close-tabs', payload }))
}));

const location = { mockServerUid: 'ms-1', workspacePath: '/tmp/ws' };
const response = { uid: 'resp-1', name: 'List pets' };

const renderModal = (deleteResult) => {
  const dispatch = jest.fn((action) => (
    action.type === 'delete-response' ? { unwrap: () => deleteResult } : action
  ));
  useDispatch.mockReturnValue(dispatch);
  const onClose = jest.fn();

  render(
    <ThemeProvider theme={themes.light}>
      <DeleteMockResponseModal location={location} response={response} onClose={onClose} />
    </ThemeProvider>
  );

  return { dispatch, onClose };
};

describe('DeleteMockResponseModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('asks before deleting and names the response', () => {
    renderModal(Promise.resolve());

    expect(screen.getByText('Delete Mock Response')).toBeInTheDocument();
    expect(screen.getByText('List pets')).toBeInTheDocument();
    expect(deleteMockResponse).not.toHaveBeenCalled();
  });

  it('deletes the response, closes its tab and drops its editor draft on confirm', async () => {
    const { onClose } = renderModal(Promise.resolve());

    fireEvent.click(screen.getByTestId('delete-mock-response-modal-submit-btn'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(deleteMockResponse).toHaveBeenCalledWith({ ...location, responseUid: 'resp-1' });
    expect(closeTabs).toHaveBeenCalledWith({ tabUids: ['resp-1'] });
    expect(removeMockResponseEditor).toHaveBeenCalledWith({ responseUid: 'resp-1' });
    expect(toast.success).toHaveBeenCalledWith('Mock response deleted');
  });

  it('cannot be dismissed while the delete is in flight', async () => {
    renderModal(new Promise(() => {}));

    const isCancelHidden = () => Boolean(screen.getByRole('button', { name: 'Cancel' }).closest('.hidden'));
    expect(isCancelHidden()).toBe(false);
    fireEvent.click(screen.getByTestId('delete-mock-response-modal-submit-btn'));

    await waitFor(() => expect(screen.getByText('Deleting...')).toBeInTheDocument());
    expect(isCancelHidden()).toBe(true);
    expect(screen.queryByTestId('modal-close-button')).not.toBeInTheDocument();
  });

  it('keeps the modal open and reports the error when deleting fails', async () => {
    const { onClose } = renderModal(Promise.reject(new Error('Mock server not found.')));

    fireEvent.click(screen.getByTestId('delete-mock-response-modal-submit-btn'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Mock server not found.'));
    expect(onClose).not.toHaveBeenCalled();
    expect(closeTabs).not.toHaveBeenCalled();
  });
});
