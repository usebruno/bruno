export const up = (): string => {
  return `
    CREATE TABLE runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_uid TEXT NOT NULL UNIQUE,
      workspace_uid TEXT NOT NULL,
      collection_uid TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      duration_ms INTEGER,
      collection_environment TEXT CHECK (collection_environment IS NULL OR json_valid(collection_environment)),
      global_environment TEXT CHECK (global_environment IS NULL OR json_valid(global_environment)),
      iteration_count INTEGER NOT NULL,
      config TEXT CHECK (config IS NULL OR json_valid(config)),
      summary TEXT CHECK (summary IS NULL OR json_valid(summary)),
      collection_environment_name TEXT GENERATED ALWAYS AS (collection_environment ->> '$.name') VIRTUAL,
      global_environment_name TEXT GENERATED ALWAYS AS (global_environment ->> '$.name') VIRTUAL,
      data_file_id INTEGER REFERENCES files(id),
      data_file_name TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX runs_collection_idx
      ON runs (workspace_uid, collection_uid, started_at, status,
        collection_environment_name, global_environment_name);
    CREATE INDEX runs_data_file_idx
      ON runs (data_file_id) WHERE data_file_id IS NOT NULL;

    ALTER TABLE runner_entries ADD COLUMN run_id INTEGER REFERENCES runs(id);
    ALTER TABLE runner_entries ADD COLUMN item_path TEXT;
    ALTER TABLE runner_entries ADD COLUMN item_name TEXT;
    ALTER TABLE runner_entries ADD COLUMN status TEXT;
    ALTER TABLE runner_entries ADD COLUMN status_message TEXT;
    ALTER TABLE runner_entries ADD COLUMN execution_ms INTEGER;
    ALTER TABLE runner_entries ADD COLUMN tests_passed INTEGER;
    ALTER TABLE runner_entries ADD COLUMN tests_failed INTEGER;

    CREATE INDEX runner_entries_run_idx
      ON runner_entries (run_id, iteration_index, created_at, id, status, tests_passed, tests_failed);

    ALTER TABLE request_logs ADD COLUMN pre_request_tests TEXT;
    ALTER TABLE request_logs ADD COLUMN post_response_tests TEXT;
    ALTER TABLE request_logs ADD COLUMN script_errors TEXT;
  `;
};

export const down = (): string => {
  return `
    DROP INDEX runner_entries_run_idx;

    ALTER TABLE runner_entries DROP COLUMN tests_failed;
    ALTER TABLE runner_entries DROP COLUMN tests_passed;
    ALTER TABLE runner_entries DROP COLUMN execution_ms;
    ALTER TABLE runner_entries DROP COLUMN status_message;
    ALTER TABLE runner_entries DROP COLUMN status;
    ALTER TABLE runner_entries DROP COLUMN item_name;
    ALTER TABLE runner_entries DROP COLUMN item_path;
    ALTER TABLE runner_entries DROP COLUMN run_id;

    ALTER TABLE request_logs DROP COLUMN script_errors;
    ALTER TABLE request_logs DROP COLUMN post_response_tests;
    ALTER TABLE request_logs DROP COLUMN pre_request_tests;

    DROP TABLE runs;
  `;
};
