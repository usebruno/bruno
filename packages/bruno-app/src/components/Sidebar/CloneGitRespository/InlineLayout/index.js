import React from 'react';
import GitPageFooter from 'components/GitPageFooter';
import StyledWrapper from './StyledWrapper';

const FOOTER_TEST_IDS = {
  root: 'clone-git-inline-footer',
  back: 'clone-git-repository-modal-back-btn',
  cancel: 'clone-git-inline-cancel',
  confirm: 'clone-git-inline-confirm'
};

const InlineLayout = ({
  confirmText,
  handleConfirm,
  handleCancel,
  confirmDisabled,
  hideFooter,
  hideCancel,
  footerLeft,
  onBack,
  children
}) => (
  <StyledWrapper className="flex flex-col flex-1 min-h-0 w-full" data-testid="clone-git-inline-layout">
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto pt-0.5 pb-4" data-testid="clone-git-inline-body">{children}</div>
    {!hideFooter && (
      <GitPageFooter
        onBack={onBack}
        leftContent={footerLeft}
        onCancel={handleCancel}
        hideCancel={hideCancel}
        confirmText={confirmText}
        onConfirm={handleConfirm}
        confirmDisabled={confirmDisabled}
        testIds={FOOTER_TEST_IDS}
      />
    )}
  </StyledWrapper>
);

export default InlineLayout;
