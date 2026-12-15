import { useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import MockConfirmModal from 'components/MockServer/MockConfirmModal';
import { deleteMockResponse } from 'providers/ReduxStore/slices/mock-server/index';
import { removeMockResponseEditor } from 'providers/ReduxStore/slices/collections';
import { closeTabs } from 'providers/ReduxStore/slices/tabs';

const DeleteMockResponseModal = ({ location, response, onClose }) => {
  const dispatch = useDispatch();
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirm = async () => {
    setIsDeleting(true);
    try {
      await dispatch(deleteMockResponse({ ...location, responseUid: response.uid })).unwrap();
      onClose();
      dispatch(closeTabs({ tabUids: [response.uid] }));
      dispatch(removeMockResponseEditor({ responseUid: response.uid }));
      toast.success('Mock response deleted');
    } catch (err) {
      toast.error(err.message || 'Failed to delete mock response');
      setIsDeleting(false);
    }
  };

  return (
    <MockConfirmModal
      title="Delete Mock Response"
      confirmText={isDeleting ? 'Deleting...' : 'Delete'}
      confirmDisabled={isDeleting}
      closeDisabled={isDeleting}
      confirmButtonColor="danger"
      dataTestId="delete-mock-response-modal"
      onClose={onClose}
      onConfirm={handleConfirm}
    >
      Are you sure you want to delete the mock response
      {' '}
      <span className="font-medium">{response.name}</span>
      ?
    </MockConfirmModal>
  );
};

export default DeleteMockResponseModal;
