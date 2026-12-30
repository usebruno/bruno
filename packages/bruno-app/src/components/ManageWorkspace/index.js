import React, { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { IconArrowLeft, IconPlus, IconFolder, IconLock, IconDots, IconCategory, IconLogin } from '@tabler/icons';
import toast from 'react-hot-toast';

import { showHomePage } from 'providers/ReduxStore/slices/app';
import { switchWorkspace } from 'providers/ReduxStore/slices/workspaces/actions';
import useCreateWorkspace from 'hooks/useCreateWorkspace';
import { showInFolder } from 'providers/ReduxStore/slices/collections/actions';
import { sortWorkspaces } from 'utils/workspaces';

import CreateWorkspace from 'components/WorkspaceSidebar/CreateWorkspace';
import RenameWorkspace from './RenameWorkspace';
import RemoveWorkspace from './RemoveWorkspace';
import DeleteWorkspace from './DeleteWorkspace';
import StyledWrapper from './StyledWrapper';
import MenuDropdown from 'ui/MenuDropdown/index';
import Button from 'ui/Button';
import StatusBadge from 'ui/StatusBadge';
import { getRevealInFolderLabel } from 'utils/common/platform';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';

const ManageWorkspace = () => {
  const dispatch = useDispatch();
  const { workspaces, activeWorkspaceUid } = useSelector((state) => state.workspaces);
  const preferences = useSelector((state) => state.app.preferences);

  const { createWorkspace: handleCreateWorkspace, isCreateWorkspaceModalOpen, closeCreateWorkspaceModal } = useCreateWorkspace();
  const [renameWorkspaceModal, setRenameWorkspaceModal] = useState({ open: false, workspace: null });
  const [removeWorkspaceModal, setRemoveWorkspaceModal] = useState({ open: false, workspace: null });
  const [deleteWorkspaceModal, setDeleteWorkspaceModal] = useState({ open: false, workspace: null });

  const sortedWorkspaces = useMemo(() => {
    const persistedWorkspaces = workspaces.filter((w) => !w.isCreating);
    return sortWorkspaces(persistedWorkspaces, preferences);
  }, [workspaces, preferences]);

  const handleBack = () => {
    dispatch(showHomePage());
  };

  const handleOpenWorkspace = (workspace) => {
    dispatch(switchWorkspace(workspace.uid));
    dispatch(showHomePage());
    toast.success(`Switched to ${workspace.name}`);
  };

  const handleShowInFolder = (workspace) => {
    if (workspace.pathname) {
      dispatch(showInFolder(workspace.pathname)).catch(() => {
        toast.error('Error opening the folder');
      });
    }
  };

  const handleRenameClick = (workspace) => {
    setRenameWorkspaceModal({ open: true, workspace });
  };

  const handleRemoveClick = (workspace) => {
    if (workspace.type === 'default') {
      toast.error('Cannot remove the default workspace');
      return;
    }
    setRemoveWorkspaceModal({ open: true, workspace });
  };

  const handleDeleteClick = (workspace) => {
    if (workspace.type === 'default') {
      toast.error('Cannot remove the default workspace');
      return;
    }
    setDeleteWorkspaceModal({ open: true, workspace });
  };

  return (
    <StyledWrapper>
      {isCreateWorkspaceModalOpen && (
        <CreateWorkspace onClose={closeCreateWorkspaceModal} />
      )}

      {renameWorkspaceModal.open && renameWorkspaceModal.workspace && (
        <RenameWorkspace
          workspace={renameWorkspaceModal.workspace}
          onClose={() => setRenameWorkspaceModal({ open: false, workspace: null })}
        />
      )}

      {removeWorkspaceModal.open && removeWorkspaceModal.workspace && (
        <RemoveWorkspace
          workspace={removeWorkspaceModal.workspace}
          onClose={() => setRemoveWorkspaceModal({ open: false, workspace: null })}
        />
      )}

      {deleteWorkspaceModal.open && deleteWorkspaceModal.workspace && (
        <DeleteWorkspace
          workspace={deleteWorkspaceModal.workspace}
          onClose={() => setDeleteWorkspaceModal({ open: false, workspace: null })}
        />
      )}

      <div className="manage-workspace-header">
        <div className="header-left">
          <div className="back-button" onClick={handleBack} data-testid="manage-workspace-back-btn">
            <IconArrowLeft size={18} strokeWidth={1.5} />
          </div>
          <span className="header-title" data-testid="manage-workspace-title">Manage Workspace</span>
        </div>
        <Button
          size="sm"
          onClick={handleCreateWorkspace}
          icon={<IconPlus size={14} strokeWidth={2} />}
          data-testid="manage-workspace-create"
        >
          Create Workspace
        </Button>
      </div>

      <div className="workspace-list">
        {sortedWorkspaces.length === 0 ? (
          <div className="empty-state">
            <span>No workspaces found</span>
          </div>
        ) : (
          sortedWorkspaces.map((workspace) => {
            const isDefault = workspace.type === 'default';
            const isActive = workspace.uid === activeWorkspaceUid;

            return (
              <div key={workspace.uid} className="workspace-item" data-testid={`workspace-item-${workspace.uid}`}>
                <div className="workspace-info">
                  <div className="workspace-name-row">
                    <span className={`workspace-icon ${isDefault ? 'default' : 'regular'}`}>
                      {isDefault ? (
                        <IconLock size={14} strokeWidth={1.5} />
                      ) : (
                        <IconCategory size={14} strokeWidth={1.5} />
                      )}
                    </span>
                    <span className="workspace-name" data-testid="workspace-row-name">{workspace.name}</span>
                    {isDefault && <StatusBadge size="md" data-testid="workspace-default-badge">Default</StatusBadge>}
                  </div>
                  {workspace.pathname && (
                    <div className="workspace-path" data-testid="workspace-path">{workspace.pathname}</div>
                  )}
                </div>

                <div className="workspace-actions">
                  <button
                    className="action-btn"
                    onClick={() => handleOpenWorkspace(workspace)}
                  >
                    <IconLogin size={14} strokeWidth={1.5} />
                    <span>Open</span>
                  </button>
                  {workspace.pathname && workspace.type !== 'default' && (
                    <button
                      className="action-btn"
                      onClick={() => handleShowInFolder(workspace)}
                    >
                      <IconFolder size={14} strokeWidth={1.5} />
                      <span>{getRevealInFolderLabel()}</span>
                    </button>
                  )}
                  {!isDefault && (
                    <MenuDropdown
                      placement="bottom-end"
                      items={[
                        { id: 'open-in-terminal', label: 'Open in Terminal', onClick: () => openDevtoolsAndSwitchToTerminal(dispatch, workspace.pathname) },
                        { id: 'rename', label: 'Rename', onClick: () => handleRenameClick(workspace) },
                        { id: 'remove', label: 'Remove', onClick: () => handleRemoveClick(workspace) },
                        { id: 'delete', label: 'Delete', className: 'delete-item', onClick: () => handleDeleteClick(workspace) }
                      ]}
                    >
                      <button className="more-actions-btn" data-testid="workspace-actions-trigger">
                        <IconDots size={14} strokeWidth={1.5} />
                      </button>
                    </MenuDropdown>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </StyledWrapper>
  );
};

export default ManageWorkspace;
