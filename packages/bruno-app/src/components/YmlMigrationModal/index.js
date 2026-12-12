import React from 'react';
import { useSelector } from 'react-redux';
import MigrateCollectionToYmlModal from 'components/MigrateCollectionToYmlModal';
import BulkMigrateCollectionsToYmlModal from 'components/BulkMigrateCollectionsToYmlModal';

const YmlMigrationModal = () => {
  const isBulkMigrationActive = useSelector((state) => state.bulkCollectionMigration.status !== 'idle');

  return isBulkMigrationActive ? <BulkMigrateCollectionsToYmlModal /> : <MigrateCollectionToYmlModal />;
};

export default YmlMigrationModal;
