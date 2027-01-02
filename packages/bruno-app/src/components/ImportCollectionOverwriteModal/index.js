import React from 'react';
import { IconAlertTriangle } from '@tabler/icons';
import Modal from 'ui/Modal';
import Button from 'ui/Button';
import path from 'utils/common/path';

/**
 * Shown when importing a collection into a location where a collection with the
 * same name already exists. Lets the user choose between overwriting (updating
 * the existing collection in place) or creating a new one (auto-renamed folder).
 */
const ImportCollectionOverwriteModal = ({
  isOpen,
  collectionName,
  collectionFolderName,
  collectionLocation,
  onOverwrite,
  onCreateNew,
  onCancel
}) => {
  if (!isOpen) {
    return null;
  }

  const targetPath = path.join(collectionLocation, collectionFolderName);

  return (
    <Modal
      size="md"
      title="Collection already exists"
      dataTestId="import-collection-overwrite-modal"
      hideClose
      disableCloseOnOutsideClick
      disableEscapeKey
      confirmText="Overwrite"
      handleConfirm={onOverwrite}
      hideCancel={true}
      footerLeft={
        (
          <>
            <Button
              type="button"
              color="secondary"
              variant="ghost"
              onMouseDown={(e) => e.preventDefault()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCreateNew();
              }}
              data-testid="import-collection-overwrite-create-new"
            >
              Create new
            </Button>
            <Button
              type="button"
              color="secondary"
              variant="ghost"
              onMouseDown={(e) => e.preventDefault()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              data-testid="import-collection-overwrite-cancel"
            >
              Cancel
            </Button>
          </>
        )
      }
    >
      <div className="bruno-modal-content px-4 py-4">
        <div className="flex items-start gap-2 mb-3">
          <IconAlertTriangle size={18} strokeWidth={1.75} />
          <div>
            <p>
              A collection named <strong>{collectionName}</strong> already exists at:
            </p>
            <span className="font-mono text-sm break-all">{targetPath}</span>
          </div>
        </div>
        <p>
          Choose how you want to proceed:
        </p>
        <ul className="list-disc pl-5 mt-2 space-y-1">
          <li>
            <strong>Overwrite:</strong> replaces the existing collection with this one, updating
            the old collection in place. Dotfiles (e.g., <code>.git</code>, <code>.env</code>)
            are preserved.
          </li>
          <li>
            <strong>Create new:</strong> imports the collection into a new, uniquely-named folder
            alongside the existing one.
          </li>
        </ul>
      </div>
    </Modal>
  );
};

export default ImportCollectionOverwriteModal;
