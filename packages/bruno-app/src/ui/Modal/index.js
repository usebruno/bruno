import React, { useEffect, useState, useRef } from 'react';
import { IconX } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';
import useFocusTrap from 'hooks/useFocusTrap';
import Button from 'ui/Button';

const ESC_KEY_CODE = 27;
const ENTER_KEY_CODE = 13;

const ModalHeader = ({ title, handleCancel, customHeader, hideClose, className = '' }) => (
  <div className={`bruno-modal-header ${className}`}>
    {customHeader ? customHeader : <>{title ? <div className="bruno-modal-header-title" data-testid="modal-title">{title}</div> : null}</>}
    {handleCancel && !hideClose ? (
      <div
        className="close cursor-pointer"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleCancel}
        data-testid="modal-close-button"
      >
        <IconX size={16} strokeWidth={1.5} />
      </div>
    ) : null}
  </div>
);

const ModalContent = ({ children, noPadding }) => (
  <div className={`bruno-modal-content ${noPadding ? '' : 'px-4 py-4'}`}>{children}</div>
);

const ModalFooter = ({
  confirmText,
  cancelText,
  handleSubmit,
  handleCancel,
  confirmDisabled,
  hideCancel,
  hideFooter,
  footerLeft,
  confirmButtonColor = 'primary',
  dataTestId = 'modal',
  className = ''
}) => {
  confirmText = confirmText || 'Save';
  cancelText = cancelText || 'Cancel';

  if (hideFooter) {
    return null;
  }

  return (
    <div className={`flex justify-between items-center p-4 bruno-modal-footer ${className}`}>
      <div>{footerLeft}</div>
      <div className="flex justify-end">
        <span className={hideCancel ? 'hidden' : 'mr-2'}>
          <Button
            type="button"
            color="secondary"
            variant="ghost"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleCancel}
          >
            {cancelText}
          </Button>
        </span>
        <span>
          <Button
            type="submit"
            color={confirmButtonColor}
            disabled={confirmDisabled}
            onClick={handleSubmit}
            className="submit"
            data-testid={`${dataTestId}-submit-btn`}
          >
            {confirmText}
          </Button>
        </span>
      </div>
    </div>
  );
};

const Modal = ({
  size,
  title,
  customHeader,
  confirmText,
  cancelText,
  handleCancel,
  handleConfirm = () => {},
  children,
  confirmDisabled,
  hideCancel,
  hideFooter,
  hideClose,
  footerLeft,
  disableCloseOnOutsideClick,
  disableEscapeKey,
  disableFocusTrap,
  onClick,
  closeModalFadeTimeout = 500,
  dataTestId,
  confirmButtonColor = 'primary',
  noPadding,
  headerClassName,
  footerClassName
}) => {
  const modalRef = useRef(null);
  const [isClosing, setIsClosing] = useState(false);

  const handleKeydown = (event) => {
    const { keyCode, shiftKey, ctrlKey, altKey, metaKey } = event;

    // Only handle events from elements inside this modal
    if (keyCode !== ESC_KEY_CODE && (!modalRef.current || !modalRef.current.contains(event.target))) {
      return;
    }

    switch (keyCode) {
      case ESC_KEY_CODE: {
        if (disableEscapeKey) return;
        return closeModal({ type: 'esc' });
      }
      case ENTER_KEY_CODE: {
        const isSubmitButton = event.target?.type === 'submit';
        // Only trigger confirm on Enter when focused on the submit button
        // or when not focused on a footer button (Cancel, Create new, etc.)
        const isFooterButton = event.target?.closest('.bruno-modal-footer button');
        if (!shiftKey && !ctrlKey && !altKey && !metaKey && handleConfirm && isSubmitButton && !confirmDisabled) {
          return handleConfirm();
        }
        // If focused on a footer button that's not the submit button, don't trigger confirm
        // and let the button's own onClick handle it (or do nothing for Cancel)
        if (isFooterButton && !isSubmitButton) {
          return;
        }
      }
    }
  };

  useFocusTrap(modalRef, !disableFocusTrap);

  const closeModal = (args) => {
    setIsClosing(true);
    setTimeout(() => handleCancel(args), closeModalFadeTimeout);
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeydown, false);
    return () => {
      document.removeEventListener('keydown', handleKeydown);
    };
  }, [disableEscapeKey, document, handleConfirm, confirmDisabled]);

  let classes = 'bruno-modal';
  if (isClosing) {
    classes += ' modal--animate-out';
  }
  if (hideFooter) {
    classes += ' modal-footer-none';
  }
  return (
    <StyledWrapper className={classes} onClick={onClick ? (e) => onClick(e) : null}>
      <div
        className={`bruno-modal-card modal-${size}`}
        ref={modalRef}
        role="dialog"
        aria-labelledby="modal-title"
        aria-describedby="modal-description"
        data-testid={dataTestId}
      >
        <ModalHeader
          title={title}
          hideClose={hideClose}
          handleCancel={() => closeModal({ type: 'icon' })}
          customHeader={customHeader}
          className={headerClassName}
        />
        <ModalContent noPadding={noPadding}>{children}</ModalContent>
        <ModalFooter
          confirmText={confirmText}
          cancelText={cancelText}
          handleCancel={() => closeModal({ type: 'button' })}
          handleSubmit={handleConfirm}
          confirmDisabled={confirmDisabled}
          hideCancel={hideCancel}
          hideFooter={hideFooter}
          footerLeft={footerLeft}
          confirmButtonColor={confirmButtonColor}
          dataTestId={dataTestId}
          className={footerClassName}
        />
      </div>

      {/* Clicking on backdrop closes the modal */}
      <div
        className="bruno-modal-backdrop"
        onClick={
          disableCloseOnOutsideClick
            ? null
            : () => {
                closeModal({ type: 'backdrop' });
              }
        }
      />
    </StyledWrapper>
  );
};

export default Modal;
