import React from 'react';
import { IconArrowLeft } from '@tabler/icons';
import Button from 'ui/Button';
import StyledWrapper from './StyledWrapper';

const GitPageFooter = ({
  onBack,
  backDisabled,
  leftContent,
  onCancel,
  cancelDisabled,
  hideCancel,
  confirmText,
  onConfirm,
  confirmDisabled,
  testIds = {}
}) => (
  <StyledWrapper className="shrink-0 flex items-center justify-between gap-2" data-testid={testIds.root}>
    <div className="flex items-center gap-3">
      {onBack && (
        <Button
          type="button"
          color="secondary"
          size="sm"
          icon={<IconArrowLeft size={13} strokeWidth={2} />}
          onClick={onBack}
          disabled={backDisabled}
          data-testid={testIds.back}
        >
          Back
        </Button>
      )}
      {leftContent}
    </div>
    <div className="flex items-center gap-2">
      {!hideCancel && (
        <Button type="button" variant="ghost" color="secondary" onClick={onCancel} disabled={cancelDisabled} data-testid={testIds.cancel}>
          Cancel
        </Button>
      )}
      <Button type="button" onClick={onConfirm} disabled={confirmDisabled} data-testid={testIds.confirm}>
        {confirmText}
      </Button>
    </div>
  </StyledWrapper>
);

export default GitPageFooter;
