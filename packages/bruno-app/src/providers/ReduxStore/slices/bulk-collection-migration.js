import { createSlice } from '@reduxjs/toolkit';
import { migrationProgressEvent } from './collection-migration';

const initialState = {
  status: 'idle', // 'idle' | 'selecting' | 'migrating' | 'cancelling' | 'done'
  workspaceUid: null,
  // item.status: 'pending' | 'migrating' | 'done' | 'failed' | 'cancelled'
  items: []
};

const toPendingItem = ({ collectionUid, collectionPathname, collectionName }) => ({
  collectionUid,
  collectionPathname,
  collectionName,
  status: 'pending',
  phase: null,
  current: 0,
  total: 0,
  error: null
});

const findItem = (state, collectionUid) => state.items.find((item) => item.collectionUid === collectionUid);

export const bulkCollectionMigrationSlice = createSlice({
  name: 'bulkCollectionMigration',
  initialState,
  reducers: {
    showBulkMigrateToYmlModal: (state, action) => {
      if (state.status !== 'idle') {
        return;
      }
      state.status = 'selecting';
      state.workspaceUid = action.payload.workspaceUid;
      state.items = [];
    },
    hideBulkMigrateToYmlModal: (state) => {
      if (state.status !== 'selecting' && state.status !== 'done') {
        return;
      }
      return initialState;
    },
    bulkMigrationStarted: (state, action) => {
      if (state.status !== 'selecting') {
        return;
      }
      state.items = action.payload.collections.map(toPendingItem);
      state.status = 'migrating';
    },
    bulkMigrationRetryStarted: (state, action) => {
      if (state.status !== 'done') {
        return;
      }
      const { collectionUids } = action.payload;
      state.items = state.items.map((item) => (collectionUids.includes(item.collectionUid) ? toPendingItem(item) : item));
      state.status = 'migrating';
    },
    bulkMigrationItemStarted: (state, action) => {
      const item = findItem(state, action.payload.collectionUid);
      if (item) {
        item.status = 'migrating';
      }
    },
    bulkMigrationItemEnded: (state, action) => {
      const { collectionUid, status, error = null } = action.payload;
      const item = findItem(state, collectionUid);
      if (item) {
        item.status = status;
        item.error = error;
        item.phase = null;
      }
    },
    bulkMigrationCancelRequested: (state) => {
      if (state.status !== 'migrating') {
        return;
      }
      state.status = 'cancelling';
    },
    bulkMigrationEnded: (state) => {
      if (state.status !== 'migrating' && state.status !== 'cancelling') {
        return;
      }
      state.items.forEach((item) => {
        if (item.status === 'pending') {
          item.status = 'cancelled';
        }
      });
      state.status = 'done';
    }
  },
  extraReducers: (builder) => {
    builder.addCase(migrationProgressEvent, (state, action) => {
      const { collectionUid, phase, current, total } = action.payload;
      const item = findItem(state, collectionUid);
      if (!item || item.status !== 'migrating') {
        return;
      }
      item.phase = phase;
      item.current = current;
      item.total = total;
    });
  }
});

export const {
  showBulkMigrateToYmlModal,
  hideBulkMigrateToYmlModal,
  bulkMigrationStarted,
  bulkMigrationRetryStarted,
  bulkMigrationItemStarted,
  bulkMigrationItemEnded,
  bulkMigrationCancelRequested,
  bulkMigrationEnded
} = bulkCollectionMigrationSlice.actions;

export default bulkCollectionMigrationSlice.reducer;
