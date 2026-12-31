import { IconAlertTriangle } from '@tabler/icons';
import Button from 'ui/Button';
import Modal from 'components/Modal';
import StyledWrapper from './StyledWrapper';

const describeLocation = ({ kind, isLocalOrPrivate }) => {
  if (kind === 'network-share') {
    return 'This reads a file from a network share, so your computer connects to that server.';
  }
  if (kind === 'file') {
    return 'This reads a file on your computer.';
  }
  return isLocalOrPrivate ? 'This points to your computer or a private network.' : null;
};

const SourceReviewModal = ({ sourceState, isBusy, onApprove, onClose }) => {
  const locationWarning = describeLocation(sourceState);

  return (
    <Modal size="md" title="Review spec source" dataTestId="openapi-sync-source-review-modal" hideFooter={true} handleCancel={onClose}>
      <StyledWrapper className="flex flex-col items-start gap-2">
        <p className="source-review-description">
          Bruno will check for updates from the spec source only after you approve it.
        </p>
        <code className="source-review-url max-w-full px-1.5 py-0.5 rounded break-all" data-testid="openapi-sync-source-url">{sourceState.source}</code>
        {locationWarning && (
          <div className="source-review-warning flex items-center gap-1.5" data-testid="openapi-sync-source-warning">
            <IconAlertTriangle size={14} aria-hidden="true" />
            <span>{locationWarning} Only approve it if you expected this.</span>
          </div>
        )}
        <div className="flex justify-end gap-2 w-full mt-4">
          <Button variant="ghost" color="secondary" onClick={onClose} disabled={isBusy} data-testid="openapi-sync-source-review-cancel">
            Cancel
          </Button>
          <Button onClick={onApprove} loading={isBusy} data-testid="openapi-sync-source-approve">
            Approve spec source
          </Button>
        </div>
      </StyledWrapper>
    </Modal>
  );
};

export default SourceReviewModal;
