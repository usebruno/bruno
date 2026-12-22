export const up = (): string => {
  return `
    ALTER TABLE history_entries ADD COLUMN item_name TEXT;
    ALTER TABLE history_entries ADD COLUMN item_path TEXT CHECK (item_path IS NULL OR json_valid(item_path));

    DROP INDEX history_entries_collection_idx;
    CREATE INDEX history_entries_workspace_idx
      ON history_entries (workspace_uid, created_at);
  `;
};

export const down = (): string => {
  return `
    DROP INDEX history_entries_workspace_idx;
    CREATE INDEX history_entries_collection_idx
      ON history_entries (workspace_uid, collection_uid, created_at);

    ALTER TABLE history_entries DROP COLUMN item_path;
    ALTER TABLE history_entries DROP COLUMN item_name;
  `;
};
