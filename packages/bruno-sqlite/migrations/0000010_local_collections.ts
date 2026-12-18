export const up = (): string => {
  return `
    CREATE TABLE local_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path_normalized TEXT NOT NULL UNIQUE,
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      modified_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX idx_local_collections_updated_at ON local_collections(updated_at);
  `;
};

export const down = (): string => {
  return `
    DROP INDEX IF EXISTS idx_local_collections_updated_at;
    DROP TABLE IF EXISTS local_collections;
  `;
};
