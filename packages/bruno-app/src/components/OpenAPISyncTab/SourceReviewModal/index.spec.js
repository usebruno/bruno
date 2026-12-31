import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import SourceReviewModal from './index';

const renderModal = (sourceState) => {
  const onApprove = jest.fn();
  const onClose = jest.fn();
  const utils = render(
    <ThemeProvider theme={themes.light}>
      <SourceReviewModal sourceState={sourceState} isBusy={false} onApprove={onApprove} onClose={onClose} />
    </ThemeProvider>
  );
  return { ...utils, onApprove, onClose };
};

describe('SourceReviewModal', () => {
  it('shows the full source and warns when it points to a private address', () => {
    const { getByTestId } = renderModal({ status: 'pending', source: 'http://127.0.0.1:4825/openapi.json', kind: 'url', isLocalOrPrivate: true });

    expect(getByTestId('openapi-sync-source-url')).toHaveTextContent('http://127.0.0.1:4825/openapi.json');
    expect(getByTestId('openapi-sync-source-warning')).toHaveTextContent('your computer or a private network');
  });

  it('warns that a file source reads a file on this computer', () => {
    const { getByTestId } = renderModal({ status: 'pending', source: '/home/me/spec.yaml', kind: 'file', isLocalOrPrivate: true });

    expect(getByTestId('openapi-sync-source-warning')).toHaveTextContent('reads a file on your computer');
  });

  it('shows no warning for a public url', () => {
    const { queryByTestId } = renderModal({ status: 'pending', source: 'https://api.example.com/openapi.json', kind: 'url', isLocalOrPrivate: false });

    expect(queryByTestId('openapi-sync-source-warning')).not.toBeInTheDocument();
  });

  it('approves only when Approve spec source is clicked, and Cancel just closes', () => {
    const { getByTestId, onApprove, onClose } = renderModal({ status: 'pending', source: 'https://api.example.com/openapi.json', kind: 'url', isLocalOrPrivate: false });

    fireEvent.click(getByTestId('openapi-sync-source-review-cancel'));
    expect(onClose).toHaveBeenCalled();
    expect(onApprove).not.toHaveBeenCalled();

    fireEvent.click(getByTestId('openapi-sync-source-approve'));
    expect(onApprove).toHaveBeenCalled();
  });
});
