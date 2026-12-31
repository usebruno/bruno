import { useState, useRef, useEffect, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconCategory, IconBox, IconSettings, IconX, IconCheck } from '@tabler/icons';
import { renameWorkspaceAction, confirmWorkspaceCreation, cancelWorkspaceCreation } from 'providers/ReduxStore/slices/workspaces/actions';
import { updateWorkspace } from 'providers/ReduxStore/slices/workspaces';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { getWorkspaceTab } from 'utils/tabs';
import toast from 'react-hot-toast';
import CreateWorkspace from 'components/WorkspaceSidebar/CreateWorkspace';
import Breadcrumb from './Breadcrumb';
import StyledWrapper from './StyledWrapper';
import { HEADER_ACTIONS } from './actions';

const PageHeader = ({ collection, isScratchCollection, group, tab }) => {
  const dispatch = useDispatch();

  // Get the current active workspace
  const currentWorkspace = useSelector(selectActiveWorkspace);

  // Workspace rename state
  const [isRenamingWorkspace, setIsRenamingWorkspace] = useState(false);
  const [workspaceNameInput, setWorkspaceNameInput] = useState('');
  const [workspaceNameError, setWorkspaceNameError] = useState('');
  const [createWorkspaceModalOpen, setCreateWorkspaceModalOpen] = useState(false);

  const workspaceNameInputRef = useRef(null);
  const workspaceRenameContainerRef = useRef(null);
  const openingAdvancedRef = useRef(false);
  const clickedOutsideRef = useRef(false);
  const handleSaveRef = useRef(null);
  const tempWorkspaceUidRef = useRef(null);
  const isSavingRef = useRef(false);

  // Auto-enter rename mode when workspace is newly created
  useEffect(() => {
    if (isScratchCollection && currentWorkspace?.isNewlyCreated) {
      dispatch(updateWorkspace({ uid: currentWorkspace.uid, isNewlyCreated: false }));
      setIsRenamingWorkspace(true);
      setWorkspaceNameInput(currentWorkspace.name || '');
      setWorkspaceNameError('');
    }
  }, [isScratchCollection, currentWorkspace?.isNewlyCreated, currentWorkspace?.uid, currentWorkspace?.name, dispatch]);

  const handleCancelWorkspaceRename = useCallback(() => {
    if (openingAdvancedRef.current) return;
    if (currentWorkspace?.isCreating) {
      dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
      return;
    }
    setIsRenamingWorkspace(false);
    setWorkspaceNameInput('');
    setWorkspaceNameError('');
  }, [currentWorkspace?.isCreating, currentWorkspace?.uid, dispatch]);

  useEffect(() => {
    if (!isRenamingWorkspace) return;

    const handleClickOutside = (event) => {
      if (workspaceRenameContainerRef.current && !workspaceRenameContainerRef.current.contains(event.target)) {
        if (currentWorkspace?.isCreating) {
          clickedOutsideRef.current = true;
          handleSaveRef.current?.();
        } else {
          handleCancelWorkspaceRename();
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    const timer = setTimeout(() => {
      workspaceNameInputRef.current?.focus();
      workspaceNameInputRef.current?.select();
    }, 50);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      clearTimeout(timer);
    };
  }, [isRenamingWorkspace, handleCancelWorkspaceRename, currentWorkspace?.isCreating]);

  if (!collection) {
    return null;
  }

  // Display name and icon based on context
  const displayName = isScratchCollection
    ? (currentWorkspace?.name || 'Untitled Workspace')
    : (collection.name || 'Untitled Collection');

  const DisplayIcon = isScratchCollection ? IconCategory : IconBox;

  // Workspace action handlers (only used when isScratchCollection is true)
  const handleRenameWorkspaceClick = () => {
    setIsRenamingWorkspace(true);
    setWorkspaceNameInput(currentWorkspace?.name || '');
    setWorkspaceNameError('');
  };

  const validateWorkspaceName = (name) => {
    const trimmed = name?.trim();
    if (!trimmed) {
      return 'Name is required';
    }
    if (trimmed.length > 255) {
      return 'Must be 255 characters or less';
    }
    return null;
  };

  const handleSaveWorkspaceRename = () => {
    const fromOutside = clickedOutsideRef.current;
    clickedOutsideRef.current = false;

    if (openingAdvancedRef.current) return;
    if (isSavingRef.current) return;

    const trimmedName = workspaceNameInput?.trim();
    if (!trimmedName) {
      if (fromOutside && currentWorkspace?.isCreating) {
        dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
        return;
      }
      setWorkspaceNameError('Name is required');
      return;
    }

    const error = validateWorkspaceName(workspaceNameInput);
    if (error) {
      setWorkspaceNameError(error);
      if (fromOutside && currentWorkspace?.isCreating) {
        dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
      }
      return;
    }

    const uid = currentWorkspace?.uid;
    if (!uid) return;

    isSavingRef.current = true;

    if (currentWorkspace?.isCreating) {
      dispatch(confirmWorkspaceCreation(uid, trimmedName))
        .then(() => {
          setIsRenamingWorkspace(false);
          setWorkspaceNameInput('');
          setWorkspaceNameError('');
          toast.success('Workspace created!');
        })
        .catch((err) => {
          toast.error(err?.message || 'An error occurred while creating the workspace');
        })
        .finally(() => {
          isSavingRef.current = false;
        });
    } else {
      dispatch(renameWorkspaceAction(uid, workspaceNameInput))
        .then(() => {
          toast.success('Workspace renamed!');
          setIsRenamingWorkspace(false);
          setWorkspaceNameInput('');
          setWorkspaceNameError('');
        })
        .catch((err) => {
          toast.error(err?.message || 'An error occurred while renaming the workspace');
          setWorkspaceNameError(err?.message || 'Failed to rename workspace');
        })
        .finally(() => {
          isSavingRef.current = false;
        });
    }
  };

  // Keep ref in sync so click-outside handler always has the latest save logic
  handleSaveRef.current = handleSaveWorkspaceRename;

  const handleWorkspaceNameChange = (e) => {
    setWorkspaceNameInput(e.target.value);
    if (workspaceNameError) {
      setWorkspaceNameError('');
    }
  };

  const handleWorkspaceNameKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveWorkspaceRename();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelWorkspaceRename();
    }
  };

  const handleOpenAdvancedCreate = () => {
    openingAdvancedRef.current = true;
    tempWorkspaceUidRef.current = currentWorkspace?.isCreating ? currentWorkspace.uid : null;
    setCreateWorkspaceModalOpen(true);
  };

  const handleAdvancedCreateClose = () => {
    openingAdvancedRef.current = false;
    setCreateWorkspaceModalOpen(false);
    setIsRenamingWorkspace(false);
    setWorkspaceNameInput('');
    setWorkspaceNameError('');
    const tempUid = tempWorkspaceUidRef.current;
    tempWorkspaceUidRef.current = null;
    // Clean up the temp workspace (cancelWorkspaceCreation only switches to default
    // if the temp workspace was still active, so this is safe after modal success too)
    if (tempUid) {
      dispatch(cancelWorkspaceCreation(tempUid));
    }
  };

  const handleDisplayIconClick = () => {
    dispatch(addTab(isScratchCollection
      ? getWorkspaceTab(collection.uid, 'workspaceOverview')
      : { uid: collection.uid, collectionUid: collection.uid, type: 'collection-settings', preview: false }));
  };

  const Actions = HEADER_ACTIONS[group];

  return (
    <StyledWrapper data-testid="collection-header">
      {createWorkspaceModalOpen && (
        <CreateWorkspace onClose={handleAdvancedCreateClose} />
      )}

      <div className="flex items-center justify-between gap-2 pt-2 px-4">
        {/* Left side: Switcher dropdown or rename input */}
        <div className="collection-switcher">
          {isRenamingWorkspace ? (
            <div className="workspace-rename-container" ref={workspaceRenameContainerRef}>
              <DisplayIcon size={18} strokeWidth={1.5} className="cursor-pointer display-icon" />
              <div className="workspace-input-wrapper">
                <input
                  ref={workspaceNameInputRef}
                  type="text"
                  className="workspace-name-input"
                  data-testid="workspace-inline-name-input"
                  value={workspaceNameInput}
                  onChange={handleWorkspaceNameChange}
                  onKeyDown={handleWorkspaceNameKeyDown}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck="false"
                />
                {currentWorkspace?.isCreating && (
                  <button
                    className="cog-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleOpenAdvancedCreate}
                    title="Advanced options"
                  >
                    <IconSettings size={13} strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <div className="inline-actions">
                <button
                  className="inline-action-btn save"
                  onClick={handleSaveWorkspaceRename}
                  onMouseDown={(e) => e.preventDefault()}
                  title={currentWorkspace?.isCreating ? 'Create' : 'Save'}
                >
                  <IconCheck size={14} strokeWidth={2} />
                </button>
                <button
                  className="inline-action-btn cancel"
                  onClick={handleCancelWorkspaceRename}
                  onMouseDown={(e) => e.preventDefault()}
                  title="Cancel"
                >
                  <IconX size={14} strokeWidth={2} />
                </button>
              </div>
              {workspaceNameError && (
                <span className="workspace-error">{workspaceNameError}</span>
              )}
            </div>
          ) : (
            <Breadcrumb
              collection={collection}
              tab={tab}
              isScratchCollection={isScratchCollection}
              rootName={displayName}
              onRootClick={handleDisplayIconClick}
            />
          )}
        </div>

        <div className="header-actions flex gap-1.5 items-center" data-testid="collection-header-actions">
          <Actions
            collection={collection}
            isScratchCollection={isScratchCollection}
            tab={tab}
            isRenamingWorkspace={isRenamingWorkspace}
            onRenameWorkspace={handleRenameWorkspaceClick}
          />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default PageHeader;
