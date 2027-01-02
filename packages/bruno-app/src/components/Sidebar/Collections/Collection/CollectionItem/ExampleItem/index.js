import React, { useState, useRef, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useDrag } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { addTab, makeTabPermanent } from 'providers/ReduxStore/slices/tabs';
import {
  updateResponseExample,
  cloneResponseExample
} from 'providers/ReduxStore/slices/collections';
import { saveRequest } from 'providers/ReduxStore/slices/collections/actions';
import { insertTaskIntoQueue } from 'providers/ReduxStore/slices/app';
import { uuid } from 'utils/common';
import { IconDots, IconEdit, IconCopy, IconTrash, IconCode } from '@tabler/icons';
import ExampleIcon from 'components/Icons/ExampleIcon';
import range from 'lodash/range';
import classnames from 'classnames';
import ContextMenu from 'ui/ContextMenu';
import MenuDropdown from 'ui/MenuDropdown';
import Modal from 'ui/Modal';
import DeleteResponseExampleModal from './DeleteResponseExampleModal';
import GenerateCodeItem from '../GenerateCodeItem';
import toast from 'react-hot-toast';
import StyledWrapper from './StyledWrapper';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import useSidebarSelectionClick from 'hooks/useSidebarSelectionClick';
import { startBlockedDragTracking } from 'utils/dragBlockedCursor';

const ExampleItem = ({ example, item, collection, depth, searchText, openBulkMenu, isItemMultiDragDisabled, multiDragCollections, multiDragItems }) => {
  const { dropdownContainerRef } = useSidebarAccordion();
  const dispatch = useDispatch();
  const activeTabUid = useSelector((state) => state.tabs?.activeTabUid);
  const isExampleActive = activeTabUid === example.uid;
  const [editName, setEditName] = useState(example.name || '');
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [generateCodeItemModalOpen, setGenerateCodeItemModalOpen] = useState(false);
  const exampleRef = useRef(null);
  const [contextMenuPosition, setContextMenuPosition] = useState(null);

  const selectedSidebarUids = useSelector((state) => state.collections.selectedSidebarUids);
  const isSelected = selectedSidebarUids.includes(example.uid);
  const isMultiSelected = isSelected && selectedSidebarUids.length > 1;
  const handleSelectionClick = useSidebarSelectionClick({ uid: example.uid, searchText });

  // In the flat/virtualized sidebar an example row is a sibling of its parent request,
  // not a child, so we derive the parent request's multi-drag state here rather than
  // receiving it as props from the parent (as the nested tree did on main).
  const parentIsSelected = selectedSidebarUids.includes(item.uid);
  const parentIsMultiSelected = parentIsSelected && selectedSidebarUids.length > 1;
  const parentMultiDragItems = parentIsMultiSelected ? multiDragItems : null;
  const isParentRedirectedToCollectionDrag = parentIsMultiSelected && multiDragCollections?.length > 0;
  const isParentDragDisabled = parentIsMultiSelected && isItemMultiDragDisabled && !isParentRedirectedToCollectionDrag;

  const isRedirectedToRequestDrag = isMultiSelected && selectedSidebarUids.includes(item.uid) && !isParentDragDisabled;

  const [, drag, dragPreview] = useDrag({
    type: 'collection-item',
    item: {
      ...item,
      sourceCollectionUid: collection.uid,
      wasSelected: true,
      ...(parentMultiDragItems ? { multiSelectedItems: parentMultiDragItems } : {})
    },
    canDrag: isRedirectedToRequestDrag,
    options: {
      dropEffect: 'move'
    }
  });
  drag(exampleRef);
  dragPreview(getEmptyImage(), { captureDraggingState: true });

  // Indentation comes from the flattener, which already emits example rows one level
  // deeper than their parent request.
  const indents = range(depth);

  const handleExampleClick = () => {
    const exampleIndex = item?.examples?.findIndex((ex) => ex.uid === example.uid);

    dispatch(addTab({
      uid: example.uid,
      collectionUid: collection.uid,
      type: 'response-example',
      itemUid: item.uid,
      pathname: item.pathname,
      exampleName: example.name,
      exampleIndex: typeof exampleIndex === 'number' && exampleIndex >= 0 ? exampleIndex : undefined
    }));
  };

  const handleClick = (event) => {
    if (handleSelectionClick(event)) return;
    if (event && event.detail !== 1) return;
    handleExampleClick();
  };

  const handleDoubleClick = () => {
    dispatch(makeTabPermanent({ uid: example.uid }));
  };

  const handleRename = () => {
    setEditName(example.name); // Set current name when opening modal
    setShowRenameModal(true);
  };

  // Update editName when example changes
  useEffect(() => {
    setEditName(example.name);
  }, [example.name]);

  const handleClone = async () => {
    // Calculate the index where the cloned example will be saved
    // It will be at the end of the examples array
    const existingExamples = item.draft?.examples || item.examples || [];
    const clonedExampleIndex = existingExamples.length;
    const clonedExampleUid = uuid();

    dispatch(cloneResponseExample({
      itemUid: item.uid,
      collectionUid: collection.uid,
      exampleUid: example.uid,
      clonedUid: clonedExampleUid
    }));

    // Save the request
    await dispatch(saveRequest(item.uid, collection.uid, true));

    // Task middleware will track this and open the example in a new tab once the file is reloaded
    dispatch(insertTaskIntoQueue({
      uid: clonedExampleUid,
      type: 'OPEN_EXAMPLE',
      collectionUid: collection.uid,
      itemUid: item.uid,
      exampleIndex: clonedExampleIndex
    }));
  };

  const handleDelete = () => {
    setShowDeleteModal(true);
  };

  const handleGenerateCode = () => {
    // Check if example has a request URL
    if (
      (example?.request?.url !== '' && example?.request?.url !== undefined)
      || (item?.request?.url !== '' && item?.request?.url !== undefined)
      || (item?.draft?.request?.url !== undefined && item?.draft?.request?.url !== '')
    ) {
      setGenerateCodeItemModalOpen(true);
    } else {
      toast.error('URL is required');
    }
  };

  const handleRenameConfirm = (newName) => {
    // Find the example index in the original examples array
    dispatch(updateResponseExample({
      itemUid: item.uid,
      collectionUid: collection.uid,
      exampleUid: example.uid,
      example: {
        name: newName
      }
    }));
    dispatch(saveRequest(item.uid, collection.uid, true))
      .then(() => {
        toast.success(`Example renamed to "${newName}"`);
        setShowRenameModal(false);
      });
  };

  // Build menu items for MenuDropdown
  const buildMenuItems = () => {
    return [
      {
        id: 'rename',
        leftSection: IconEdit,
        label: 'Rename',
        onClick: handleRename,
        testId: 'response-example-rename-option'
      },
      {
        id: 'clone',
        leftSection: IconCopy,
        label: 'Clone',
        onClick: handleClone,
        testId: 'response-example-clone-option'
      },
      {
        id: 'generate-code',
        leftSection: IconCode,
        label: 'Generate Code',
        onClick: handleGenerateCode,
        testId: 'response-example-generate-code-option'
      },
      { id: 'separator-1', type: 'divider' },
      {
        id: 'delete',
        leftSection: IconTrash,
        label: 'Delete',
        className: 'delete-item',
        onClick: handleDelete,
        testId: 'response-example-delete-option'
      }
    ];
  };

  // Handle right-click context menu
  const handleContextMenu = (e) => {
    // The row's modals are rendered inside it, so a right-click in one of them bubbles up to here.
    // It must not open the menu of the row that sits behind the modal.
    if (e.target.closest('.bruno-modal')) {
      return;
    }

    // The menu itself is rendered outside the row. A right-click on one of its items must not open the menu again.
    if (!e.currentTarget.contains(e.target)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (isMultiSelected) {
      openBulkMenu(e);
      return;
    }

    setContextMenuPosition({ x: e.clientX, y: e.clientY });
  };

  const itemRowClassName = classnames('flex collection-item-name relative items-center', {
    'item-focused-in-tab': isExampleActive,
    'collection-item-selected': isSelected,
    'drag-disabled': !isRedirectedToRequestDrag
  });

  return (
    <StyledWrapper
      ref={exampleRef}
      data-testid="sidebar-response-example-item"
      data-selected={isSelected ? 'true' : undefined}
      className={itemRowClassName}
      onMouseDown={isMultiSelected && !isRedirectedToRequestDrag ? startBlockedDragTracking : undefined}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
    >
      {contextMenuPosition && (
        <ContextMenu
          visible
          position={contextMenuPosition}
          items={buildMenuItems()}
          onClose={() => setContextMenuPosition(null)}
          placement="bottom-start"
          offset={[0, 0]}
          appendTo={dropdownContainerRef?.current || document.body}
          popperOptions={{ strategy: 'fixed' }}
          data-testid="response-example-menu"
        />
      )}
      {indents && indents.length
        ? indents.map((i) => (
            <div
              className="indent-block"
              key={i}
              style={{ width: 16, minWidth: 16, height: '100%' }}
            >
              &nbsp;{/* Indent */}
            </div>
          ))
        : null}
      <div
        className="flex flex-grow items-center h-full overflow-hidden"
        style={{ paddingLeft: 8 }}
      >
        <div style={{ width: 16, minWidth: 16 }}></div>
        <ExampleIcon size={16} color="currentColor" className="example-icon mr-1 flex-shrink-0" />
        <span className="item-name truncate">{example.name}</span>
      </div>
      {!isMultiSelected && (
        <div className="menu-icon pr-2">
          <MenuDropdown
            items={buildMenuItems()}
            placement="bottom-start"
            appendTo={dropdownContainerRef?.current || document.body}
            popperOptions={{ strategy: 'fixed' }}
            data-testid="response-example-menu"
          >
            <IconDots size={22} data-testid="response-example-menu-icon" />
          </MenuDropdown>
        </div>
      )}

      {showRenameModal && (
        <Modal
          size="sm"
          title="Rename Example"
          handleCancel={() => {
            setShowRenameModal(false);
            setEditName(example.name); // Reset to original name on cancel
          }}
          handleConfirm={() => handleRenameConfirm(editName)}
          confirmText="Rename"
          cancelText="Cancel"
          confirmDisabled={!editName || !editName.trim()}
        >
          <div>
            <label htmlFor="renameExampleName" className="block font-medium">
              Example Name
            </label>
            <input
              data-testid="rename-example-name-input"
              id="renameExampleName"
              type="text"
              className="textbox mt-2"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Enter example name..."
              autoFocus
              required
            />
          </div>
        </Modal>
      )}

      {showDeleteModal && (
        <DeleteResponseExampleModal
          onClose={() => setShowDeleteModal(false)}
          example={example}
          item={item}
          collection={collection}
        />
      )}

      {generateCodeItemModalOpen && (
        <GenerateCodeItem
          collectionUid={collection.uid}
          item={item}
          onClose={() => setGenerateCodeItemModalOpen(false)}
          isExample={true}
          exampleUid={example.uid}
        />
      )}
    </StyledWrapper>
  );
};

export default ExampleItem;
