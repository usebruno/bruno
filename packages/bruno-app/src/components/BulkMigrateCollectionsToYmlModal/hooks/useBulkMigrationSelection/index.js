import { useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { migrateCollectionsToYml } from 'providers/ReduxStore/slices/collections/actions';
import useBruCollectionsInWorkspace from 'hooks/useBruCollectionsInWorkspace';
import { collectCollectionDrafts } from 'utils/collections/drafts';

const useBulkMigrationSelection = ({ workspaceUid, isSelecting }) => {
  const dispatch = useDispatch();
  const { bruCollections: candidates, ymlCollectionsCount } = useBruCollectionsInWorkspace(workspaceUid);
  const [selectedUids, setSelectedUids] = useState(() => candidates.map((collection) => collection.uid));
  const [showDraftsStep, setShowDraftsStep] = useState(false);

  const draftsByUid = useMemo(
    () => (isSelecting
      ? Object.fromEntries(candidates.map((collection) => [collection.uid, collectCollectionDrafts(collection)]))
      : {}),
    [isSelecting, candidates]
  );

  const selected = candidates.filter((collection) => selectedUids.includes(collection.uid));
  const drafts = selected.flatMap((collection) => draftsByUid[collection.uid] || []);
  const allSelected = candidates.length > 0 && selected.length === candidates.length;

  const toggleCollection = (collectionUid) => {
    setSelectedUids((previous) =>
      previous.includes(collectionUid)
        ? previous.filter((uid) => uid !== collectionUid)
        : [...previous, collectionUid]
    );
  };

  const toggleAll = () => {
    setSelectedUids(allSelected ? [] : candidates.map((collection) => collection.uid));
  };

  const startMigration = () => {
    dispatch(migrateCollectionsToYml(selected.map((collection) => collection.uid)));
  };

  const handleConvertClick = () => {
    if (drafts.length > 0) {
      setShowDraftsStep(true);
      return;
    }
    startMigration();
  };

  const handleDraftsBack = () => setShowDraftsStep(false);

  const handleDraftsResolved = () => {
    setShowDraftsStep(false);
    startMigration();
  };

  return {
    candidates,
    ymlCollectionsCount,
    selectedUids,
    selectedCount: selected.length,
    allSelected,
    draftsByUid,
    drafts,
    showDraftsStep,
    toggleCollection,
    toggleAll,
    handleConvertClick,
    handleDraftsBack,
    handleDraftsResolved
  };
};

export default useBulkMigrationSelection;
