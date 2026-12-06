export const up = (): string => {
  return `
    CREATE TABLE recent_collections (
      id TEXT NOT NULL PRIMARY KEY,
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      last_event TEXT NOT NULL CHECK (last_event IN ('opened', 'closed'))
    );

    CREATE INDEX idx_recent_collections_updated_at ON recent_collections(updated_at);
  `;
};

export const down = (): string => {
  return `
    DROP INDEX IF EXISTS idx_recent_collections_updated_at;
    DROP TABLE IF EXISTS recent_collections;
  `;
};
