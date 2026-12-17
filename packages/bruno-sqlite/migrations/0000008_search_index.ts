export const up = (): string => {
  return `
    CREATE TABLE IF NOT EXISTS search_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      collection_path TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      collection_display_name TEXT NOT NULL,
      folder_path TEXT,
      folder_display_name TEXT,
      request_display_name TEXT NOT NULL,
      sequence INTEGER,
      protocol TEXT,
      request_method TEXT,
      request_url TEXT,
      name_source_path TEXT,
      file_modified_at_ns INTEGER,
      file_content_hash TEXT,
      parse_error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (collection_path, relative_path)
    );

    CREATE INDEX IF NOT EXISTS idx_search_index_folders ON search_index(collection_path, relative_path, request_display_name, sequence) WHERE entity_type = 'folder';
    CREATE INDEX IF NOT EXISTS idx_search_index_request_folders ON search_index(collection_path, folder_path) WHERE entity_type = 'request';
    CREATE INDEX IF NOT EXISTS idx_search_index_naming_source ON search_index(collection_path, name_source_path) WHERE entity_type <> 'request';
  `;
};

export const down = (): string => {
  return `
    DROP INDEX IF EXISTS idx_search_index_naming_source;
    DROP INDEX IF EXISTS idx_search_index_request_folders;
    DROP INDEX IF EXISTS idx_search_index_folders;
    DROP TABLE IF EXISTS search_index;
  `;
};
