import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { IconEdit, IconFolder, IconHome, IconTerminal2, IconUpload } from '@tabler/icons';
import { exportWorkspaceAction } from 'providers/ReduxStore/slices/workspaces/actions';
import { showInFolder } from 'providers/ReduxStore/slices/collections/actions';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { getWorkspaceTab } from 'utils/tabs';
import { getRevealInFolderLabel } from 'utils/common/platform';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';
import EnvironmentPicker from '../EnvironmentPicker';
import MoreActionsButton from '../MoreActionsButton';

const WorkspaceHeaderActions = ({ collection, isRenamingWorkspace, onRenameWorkspace }) => {
  const dispatch = useDispatch();
  const workspace = useSelector(selectActiveWorkspace);
  const showsWorkspaceMenu = Boolean(workspace) && workspace.type !== 'default' && !isRenamingWorkspace;

  const handleShowInFolder = () => {
    if (workspace.pathname) {
      dispatch(showInFolder(workspace.pathname)).catch(() => {
        toast.error('Error opening the folder');
      });
    }
  };

  const handleExportWorkspace = () => {
    dispatch(exportWorkspaceAction(workspace.uid))
      .then((result) => {
        if (!result?.canceled) {
          toast.success('Workspace exported successfully');
        }
      })
      .catch((error) => {
        toast.error(error?.message || 'Error exporting workspace');
      });
  };

  const workspaceMenuItems = [
    {
      id: 'overview',
      label: 'Workspace Overview',
      leftSection: IconHome,
      onClick: () => dispatch(addTab(getWorkspaceTab(collection.uid, 'workspaceOverview')))
    },
    { id: 'rename', label: 'Rename', leftSection: IconEdit, onClick: onRenameWorkspace },
    { id: 'reveal', label: getRevealInFolderLabel(), leftSection: IconFolder, onClick: handleShowInFolder },
    {
      id: 'terminal',
      label: 'Open in Terminal',
      leftSection: IconTerminal2,
      onClick: () => openDevtoolsAndSwitchToTerminal(dispatch, workspace.pathname)
    },
    { id: 'export', label: 'Export', leftSection: IconUpload, onClick: handleExportWorkspace }
  ];

  return (
    <>
      {showsWorkspaceMenu && (
        <MoreActionsButton items={workspaceMenuItems} menuTestId="workspace-actions" triggerTestId="workspace-actions-trigger" />
      )}
      <EnvironmentPicker collection={collection} isScratchCollection />
    </>
  );
};

export default WorkspaceHeaderActions;
