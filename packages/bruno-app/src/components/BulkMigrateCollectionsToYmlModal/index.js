import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  retryFailedBulkMigrations,
  cancelBulkMigrateCollectionsToYml
} from 'providers/ReduxStore/slices/collections/actions';
import { hideBulkMigrateToYmlModal } from 'providers/ReduxStore/slices/bulk-collection-migration';
import { pluralizeWord } from 'utils/common';
import Modal from 'components/Modal';
import MigrationDraftsStep from 'components/MigrationDraftsStep';
import Button from 'ui/Button';
import useBulkMigrationSelection from './hooks/useBulkMigrationSelection';
import SelectionStep from './SelectionStep';
import ProgressStep from './ProgressStep';
import StyledWrapper from './StyledWrapper';

const countCollections = (count) => `${count} ${pluralizeWord('collection', count)}`;

const getItemProgress = (item) => (item.total ? item.current / item.total : 0);

const getMigrationProgress = ({ status, items }) => {
  const isRunning = status === 'migrating' || status === 'cancelling';
  const isCancelling = status === 'cancelling';

  const countByStatus = (itemStatus) => items.filter((item) => item.status === itemStatus).length;
  const convertedCount = countByStatus('done');
  const failedCount = countByStatus('failed');
  const cancelledCount = countByStatus('cancelled');
  const inProgressIndex = items.findIndex((item) => item.status === 'migrating');
  const inProgress = items[inProgressIndex];

  const finishedCount = items.filter((item) => item.status !== 'pending' && item.status !== 'migrating').length;
  const overallPercent = items.length
    ? Math.round(((finishedCount + (inProgress ? getItemProgress(inProgress) : 0)) / items.length) * 100)
    : 0;

  let summary;
  if (isCancelling) {
    summary = inProgress ? `Cancelling and restoring ${inProgress.collectionName}…` : 'Cancelling…';
  } else if (isRunning) {
    summary = `Converting ${Math.max(inProgressIndex + 1, 1)} of ${countCollections(items.length)}`;
  } else {
    summary = [
      `${convertedCount} converted`,
      failedCount > 0 && `${failedCount} failed`,
      cancelledCount > 0 && `${cancelledCount} cancelled`
    ].filter(Boolean).join(' · ');
  }

  return { isRunning, isCancelling, failedCount, cancelledCount, overallPercent, summary };
};

const getProgressTitle = ({ isRunning, failedCount, cancelledCount }) => {
  if (isRunning) {
    return 'Converting collections';
  }
  if (failedCount > 0) {
    return 'Conversion finished with errors';
  }
  return cancelledCount > 0 ? 'Conversion cancelled' : 'Conversion finished';
};

const BulkMigrateCollectionsToYmlModal = () => {
  const dispatch = useDispatch();
  const migration = useSelector((state) => state.bulkCollectionMigration);
  const workspaceName = useSelector(
    (state) => state.workspaces.workspaces.find((w) => w.uid === migration.workspaceUid)?.name
  );
  const isSelecting = migration.status === 'selecting';
  const selection = useBulkMigrationSelection({ workspaceUid: migration.workspaceUid, isSelecting });

  const handleClose = () => dispatch(hideBulkMigrateToYmlModal());

  if (isSelecting && selection.showDraftsStep) {
    return (
      <MigrationDraftsStep
        drafts={selection.drafts}
        onBack={selection.handleDraftsBack}
        onResolved={selection.handleDraftsResolved}
        onExit={handleClose}
      />
    );
  }

  let modalProps;
  let content;

  if (isSelecting) {
    modalProps = {
      title: 'Convert collections to YML',
      confirmText: `Convert ${countCollections(selection.selectedCount)}`,
      confirmDisabled: selection.selectedCount === 0,
      handleConfirm: selection.handleConvertClick,
      handleCancel: handleClose
    };
    content = (
      <SelectionStep
        workspaceName={workspaceName}
        candidates={selection.candidates}
        ymlCollectionsCount={selection.ymlCollectionsCount}
        selectedUids={selection.selectedUids}
        selectedCount={selection.selectedCount}
        allSelected={selection.allSelected}
        draftsByUid={selection.draftsByUid}
        onToggleCollection={selection.toggleCollection}
        onToggleAll={selection.toggleAll}
      />
    );
  } else {
    const progress = getMigrationProgress(migration);
    const { isRunning, isCancelling, failedCount } = progress;

    const footer = isRunning
      ? {
          confirmText: isCancelling ? 'Cancelling…' : 'Cancel',
          confirmButtonColor: 'danger',
          confirmDisabled: isCancelling,
          handleConfirm: () => dispatch(cancelBulkMigrateCollectionsToYml()).catch(() => {})
        }
      : {
          confirmText: 'Done',
          handleConfirm: handleClose,
          footerLeft: failedCount > 0 && (
            <Button
              color="secondary"
              variant="outline"
              onClick={() => dispatch(retryFailedBulkMigrations())}
              data-testid="bulk-migrate-retry"
            >
              Retry {countCollections(failedCount)}
            </Button>
          )
        };

    modalProps = {
      title: getProgressTitle(progress),
      handleCancel: handleClose,
      hideClose: isRunning,
      disableCloseOnOutsideClick: isRunning,
      hideCancel: true,
      disableEscapeKey: isRunning,
      ...footer
    };
    content = <ProgressStep items={migration.items} progress={progress} />;
  }

  return (
    <Modal size="md" dataTestId="bulk-migrate-to-yml-modal" {...modalProps}>
      <StyledWrapper>{content}</StyledWrapper>
    </Modal>
  );
};

export default BulkMigrateCollectionsToYmlModal;
