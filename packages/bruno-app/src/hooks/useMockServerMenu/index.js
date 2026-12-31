import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { IconCopy, IconPencil, IconPlayerPlay, IconPlayerStop, IconSettings, IconTrash } from '@tabler/icons';
import { mountCollection } from 'providers/ReduxStore/slices/collections/actions';
import { startMockServer, stopMockServer } from 'providers/ReduxStore/slices/mock-server/index';
import {
  getMockServerInstances,
  checkMockServerPortAvailable,
  getMockServerPortError,
  resolveMockServerStartPayload,
  resolveMockServerWorkspacePath
} from 'utils/mock-server/mock-server-instances';

const useMockServerMenu = ({ instance, collection, activeWorkspace, apiSpecs, workspaces, onEditSettings, onRename, onClone, onDelete }) => {
  const dispatch = useDispatch();
  const workspaceInstances = useSelector((state) => getMockServerInstances(state, instance.workspaceUid));
  const serverState = useSelector((state) => state.mockServer.servers[instance.uid]);
  const isRunning = serverState?.status === 'running';
  const isStarting = serverState?.status === 'starting';
  const isStopping = serverState?.status === 'stopping';

  const ensureCollectionMounted = () => {
    if (instance.sourceType !== 'collection' || !collection || collection.mountStatus === 'mounted') {
      return;
    }

    dispatch(mountCollection({
      collectionUid: collection.uid,
      collectionPathname: collection.pathname,
      brunoConfig: collection.brunoConfig
    }));
  };

  const handleStart = async () => {
    try {
      if (instance.sourceType === 'collection') {
        ensureCollectionMounted();
      }

      const portCheck = await checkMockServerPortAvailable(instance.port, workspaceInstances, {
        excludeUid: instance.uid
      });
      const portError = getMockServerPortError(portCheck, instance.port);
      if (portError) {
        toast.error(portError);
        return;
      }

      const payload = resolveMockServerStartPayload(instance, {
        collection,
        apiSpecs,
        workspacePath: resolveMockServerWorkspacePath(instance, workspaces, activeWorkspace)
      });
      const result = await dispatch(startMockServer(payload)).unwrap();

      toast.success(`Mock server started at ${result.baseUrl}`);
    } catch (err) {
      toast.error(err.message || 'Failed to start mock server');
    }
  };

  const handleStop = async () => {
    try {
      await dispatch(stopMockServer({ mockServerUid: instance.uid })).unwrap();
      toast.success('Mock server stopped');
    } catch (err) {
      toast.error(err.message || 'Failed to stop mock server');
    }
  };

  const menuItems = [
    isRunning || isStopping
      ? {
          id: 'stop',
          leftSection: IconPlayerStop,
          label: isStopping ? 'Stopping...' : 'Stop Server',
          disabled: isStopping,
          testId: `mock-server-sidebar-stop-${instance.uid}`,
          onClick: handleStop
        }
      : {
          id: 'start',
          leftSection: IconPlayerPlay,
          label: isStarting ? 'Starting...' : 'Start Server',
          disabled: isStarting,
          testId: `mock-server-sidebar-start-${instance.uid}`,
          onClick: handleStart
        },
    {
      id: 'rename',
      leftSection: IconPencil,
      label: 'Rename',
      testId: `mock-server-sidebar-rename-${instance.uid}`,
      onClick: () => onRename(instance)
    },
    {
      id: 'clone',
      leftSection: IconCopy,
      label: 'Clone',
      testId: `mock-server-sidebar-clone-${instance.uid}`,
      onClick: () => onClone(instance)
    },
    {
      id: 'settings',
      leftSection: IconSettings,
      label: 'Settings',
      onClick: () => onEditSettings(instance)
    },
    {
      id: 'delete',
      leftSection: IconTrash,
      label: 'Delete',
      className: 'delete-item',
      onClick: () => onDelete(instance)
    }
  ];

  return { menuItems, isRunning, ensureCollectionMounted };
};

export default useMockServerMenu;
