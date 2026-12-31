import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { resolveMockServerInstance, resolveMockServerWorkspacePath } from 'utils/mock-server/mock-server-instances';
import useMockServerMenu from 'components/MockServer/Sidebar/MockServers/useMockServerMenu';
import CreateMockServerModal from 'components/MockServer/CreateMockServerModal';
import CloneMockServerModal from 'components/MockServer/CloneMockServerModal';
import RenameMockServerModal from 'components/MockServer/RenameMockServerModal';
import DeleteMockServerModal from 'components/MockServer/DeleteMockServerModal';
import EnvironmentPicker from '../EnvironmentPicker';
import MoreActionsButton from '../MoreActionsButton';

const MockServerMenu = ({ instance }) => {
  const collections = useSelector((state) => state.collections.collections);
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const apiSpecs = useSelector((state) => state.apiSpec.apiSpecs);
  const activeWorkspace = useSelector(selectActiveWorkspace);
  const collection = instance.sourceType === 'collection'
    ? collections.find((item) => item.uid === instance.collectionUid)
    : null;

  const [editingInstance, setEditingInstance] = useState(null);
  const [renamingInstance, setRenamingInstance] = useState(null);
  const [cloningInstance, setCloningInstance] = useState(null);
  const [deletingInstance, setDeletingInstance] = useState(null);

  const { menuItems } = useMockServerMenu({
    instance,
    collection,
    activeWorkspace,
    apiSpecs,
    workspaces,
    onEditSettings: setEditingInstance,
    onRename: setRenamingInstance,
    onClone: setCloningInstance,
    onDelete: setDeletingInstance
  });

  return (
    <>
      {renamingInstance && (
        <RenameMockServerModal
          instance={renamingInstance}
          onClose={() => setRenamingInstance(null)}
        />
      )}
      {cloningInstance && (
        <CloneMockServerModal
          instance={cloningInstance}
          workspacePath={resolveMockServerWorkspacePath(cloningInstance, workspaces, activeWorkspace)}
          onClose={() => setCloningInstance(null)}
        />
      )}
      {editingInstance && (
        <CreateMockServerModal
          editingInstance={editingInstance}
          onClose={() => setEditingInstance(null)}
          onDelete={(target) => {
            setEditingInstance(null);
            setDeletingInstance(target);
          }}
        />
      )}
      {deletingInstance && (
        <DeleteMockServerModal
          instance={deletingInstance}
          onClose={() => setDeletingInstance(null)}
        />
      )}
      <MoreActionsButton items={menuItems} menuTestId="mock-server-header-menu" />
    </>
  );
};

const MockServerHeaderActions = ({ collection, isScratchCollection, tab }) => {
  const instance = useSelector((state) => resolveMockServerInstance(state, tab));
  return (
    <>
      {instance && <MockServerMenu key={instance.uid} instance={instance} />}
      <EnvironmentPicker collection={collection} isScratchCollection={isScratchCollection} />
    </>
  );
};

export default MockServerHeaderActions;
