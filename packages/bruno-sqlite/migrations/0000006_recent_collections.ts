export const up = (): string => {
  return `
    CREATE TABLE recent_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path_normalized TEXT NOT NULL UNIQUE, -- path, lowercased on Windows, so each folder gets one row and is not duplicated
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      opened_at INTEGER,
      removed_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      CHECK (opened_at IS NOT NULL OR removed_at IS NOT NULL)
    );

    CREATE INDEX idx_recent_collections_opened_or_removed_at
      ON recent_collections(MAX(COALESCE(opened_at, 0), COALESCE(removed_at, 0)));
  `;
};

export const down = (): string => {
  return `
    DROP INDEX IF EXISTS idx_recent_collections_opened_or_removed_at;
    DROP TABLE IF EXISTS recent_collections;
  `;
};
