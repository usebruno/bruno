import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { getWorkspaceCollections } from 'utils/collections';

const useBruCollectionsInWorkspace = (workspaceUid) => {
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const collections = useSelector((state) => state.collections.collections);

  return useMemo(() => {
    const workspace = workspaces.find((w) => w.uid === workspaceUid);
    const openCollections = getWorkspaceCollections({ collections, workspaces, activeWorkspace: workspace });

    return {
      bruCollections: openCollections.filter((collection) => collection.format === 'bru'),
      ymlCollectionsCount: openCollections.filter((collection) => collection.format === 'yml').length
    };
  }, [workspaceUid, workspaces, collections]);
};

export default useBruCollectionsInWorkspace;
