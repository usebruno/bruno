export const up = (): string => {
  return `
    DROP TABLE runner_responses;

    CREATE TABLE request_logs (
      request_uid TEXT PRIMARY KEY,
      protocol TEXT NOT NULL,
      request_method TEXT,
      request_url TEXT,
      response_status INTEGER,
      response_status_text TEXT,
      response_size INTEGER,
      round_trip_ms INTEGER,
      tests TEXT,
      assertions TEXT,
      request_metadata_file_id INTEGER REFERENCES files(id),
      request_headers_file_id INTEGER REFERENCES files(id),
      request_body_file_id INTEGER REFERENCES files(id),
      response_metadata_file_id INTEGER REFERENCES files(id),
      response_headers_file_id INTEGER REFERENCES files(id),
      response_body_file_id INTEGER REFERENCES files(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX request_logs_request_metadata_file_idx
      ON request_logs (request_metadata_file_id) WHERE request_metadata_file_id IS NOT NULL;
    CREATE INDEX request_logs_request_headers_file_idx
      ON request_logs (request_headers_file_id) WHERE request_headers_file_id IS NOT NULL;
    CREATE INDEX request_logs_request_body_file_idx
      ON request_logs (request_body_file_id) WHERE request_body_file_id IS NOT NULL;
    CREATE INDEX request_logs_response_metadata_file_idx
      ON request_logs (response_metadata_file_id) WHERE response_metadata_file_id IS NOT NULL;
    CREATE INDEX request_logs_response_headers_file_idx
      ON request_logs (response_headers_file_id) WHERE response_headers_file_id IS NOT NULL;
    CREATE INDEX request_logs_response_body_file_idx
      ON request_logs (response_body_file_id) WHERE response_body_file_id IS NOT NULL;

    CREATE TABLE request_log_messages (
      request_uid TEXT NOT NULL REFERENCES request_logs(request_uid) ON DELETE CASCADE,
      sequence INTEGER NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('sent', 'received')),
      size INTEGER NOT NULL,
      body_file_id INTEGER REFERENCES files(id),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (request_uid, sequence)
    );

    CREATE INDEX request_log_messages_body_file_idx
      ON request_log_messages (body_file_id) WHERE body_file_id IS NOT NULL;

    CREATE TABLE timeline_entries (
      request_uid TEXT PRIMARY KEY REFERENCES request_logs(request_uid) ON DELETE CASCADE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      item_uid TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX timeline_entries_item_idx
      ON timeline_entries (collection_uid, item_uid, created_at);

    CREATE TABLE network_entries (
      request_uid TEXT PRIMARY KEY REFERENCES request_logs(request_uid) ON DELETE CASCADE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      item_uid TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX network_entries_created_idx
      ON network_entries (created_at);

    CREATE TABLE history_entries (
      request_uid TEXT PRIMARY KEY REFERENCES request_logs(request_uid) ON DELETE CASCADE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      item_uid TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX history_entries_workspace_idx
      ON history_entries (workspace_uid, created_at);

    CREATE TABLE runner_entries (
      request_uid TEXT PRIMARY KEY REFERENCES request_logs(request_uid) ON DELETE CASCADE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      item_uid TEXT NOT NULL,
      iteration_index INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX runner_entries_collection_idx
      ON runner_entries (collection_uid, iteration_index);
  `;
};

export const down = (): string => {
  return `
    DROP TABLE runner_entries;
    DROP TABLE history_entries;
    DROP TABLE network_entries;
    DROP TABLE timeline_entries;
    DROP TABLE request_log_messages;
    DROP TABLE request_logs;

    CREATE TABLE runner_responses (
      request_uid TEXT PRIMARY KEY,
      collection_uid TEXT NOT NULL,
      request_file_id INTEGER REFERENCES files(id),
      response_file_id INTEGER REFERENCES files(id),
      body_file_id INTEGER REFERENCES files(id),
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      iteration_index INTEGER NOT NULL DEFAULT 0
    );
  `;
};
