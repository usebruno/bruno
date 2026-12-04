export const up = (): string => {
  return `
    CREATE TABLE request_exchanges (
      request_uid TEXT PRIMARY KEY,
      status INTEGER,
      duration INTEGER,
      size INTEGER,
      request_file_id INTEGER REFERENCES files(id),
      response_file_id INTEGER REFERENCES files(id),
      body_file_id INTEGER REFERENCES files(id),
      status_text TEXT,
      method TEXT,
      url TEXT,
      tests TEXT,
      assertions TEXT
    );

    CREATE TABLE single_request_entries (
      request_uid TEXT PRIMARY KEY REFERENCES request_exchanges(request_uid) ON DELETE CASCADE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      item_uid TEXT,
      created_at INTEGER NOT NULL,
      in_timeline INTEGER NOT NULL DEFAULT 0,
      in_network INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX single_request_entries_timeline_idx
      ON single_request_entries (collection_uid, item_uid, created_at) WHERE in_timeline = 1;
    CREATE INDEX single_request_entries_network_idx
      ON single_request_entries (workspace_uid, created_at) WHERE in_network = 1;
  `;
};
export const down = (): string => {
  return `
    DROP INDEX IF EXISTS single_request_entries_timeline_idx;
    DROP INDEX IF EXISTS single_request_entries_network_idx;
    DROP TABLE IF EXISTS single_request_entries;
    DROP TABLE IF EXISTS request_exchanges;
  `;
};
