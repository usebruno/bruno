import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { mountCollection } from 'providers/ReduxStore/slices/collections/actions';
import { findCollectionByUid } from 'utils/collections';
import { selectActiveTab, selectOnScreenWorkspaceUid } from 'src/selectors/tab';
import { selectActiveWorkspace } from 'src/selectors/collections';

export const MOUNT_DELAY_AFTER_FOCUS_MS = 300;

const useMountActiveTabCollection = () => {
  const dispatch = useDispatch();
  const collection = useSelector((state) => {
    const activeTab = selectActiveTab(state);
    return activeTab ? findCollectionByUid(state.collections.collections, activeTab.collectionUid) : null;
  });
  const onScreenWorkspaceUid = useSelector(selectOnScreenWorkspaceUid);
  const workspacePathname = useSelector((state) => selectActiveWorkspace(state)?.pathname || null);
  const attemptedCollectionUids = useRef(new Set());
  const lastWorkspaceUidRef = useRef(null);

  useEffect(() => {
    const isFirstFocusInWorkspace = lastWorkspaceUidRef.current !== onScreenWorkspaceUid;
    lastWorkspaceUidRef.current = onScreenWorkspaceUid;
    if (!collection?.pathname || collection.mountStatus !== 'unmounted' || attemptedCollectionUids.current.has(collection.uid)) {
      return;
    }

    const timer = setTimeout(() => {
      attemptedCollectionUids.current.add(collection.uid);
      dispatch(mountCollection({
        collectionUid: collection.uid,
        collectionPathname: collection.pathname,
        brunoConfig: collection.brunoConfig,
        workspacePathname
      })).catch((err) => console.error('Failed to load the collection of the active tab:', err));
    }, isFirstFocusInWorkspace ? 0 : MOUNT_DELAY_AFTER_FOCUS_MS);
    return () => clearTimeout(timer);
  }, [collection?.uid, collection?.mountStatus, onScreenWorkspaceUid]);
};

export default useMountActiveTabCollection;
