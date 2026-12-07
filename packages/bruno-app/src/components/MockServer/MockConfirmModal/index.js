import Portal from 'components/Portal';
import Modal from 'components/Modal';

const MockConfirmModal = ({
  title,
  confirmText,
  cancelText = 'Cancel',
  onConfirm,
  onClose,
  confirmDisabled = false,
  closeDisabled = false,
  confirmButtonColor,
  dataTestId,
  size = 'sm',
  children
}) => (
  <Portal>
    <Modal
      size={size}
      title={title}
      confirmText={confirmText}
      cancelText={cancelText}
      handleConfirm={onConfirm}
      handleCancel={onClose}
      confirmDisabled={confirmDisabled}
      hideCancel={closeDisabled}
      hideClose={closeDisabled}
      disableEscapeKey={closeDisabled}
      disableCloseOnOutsideClick={closeDisabled}
      confirmButtonColor={confirmButtonColor}
      dataTestId={dataTestId}
    >
      {children}
    </Modal>
  </Portal>
);

export default MockConfirmModal;
