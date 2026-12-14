// Shared by OSS and EE GitHub discovery: keep this file byte-identical in usebruno/bruno and bruno-ee.
// Times are epoch milliseconds. Deleting the gh_cache_account row clears every table through ON DELETE CASCADE.
export const up = (): string => {
  return `
    CREATE TABLE gh_cache_account (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      api_host TEXT NOT NULL,
      gh_user_id INTEGER NOT NULL,
      gh_username TEXT NOT NULL,
      token_hash TEXT NOT NULL CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );

    CREATE TABLE gh_searches (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES gh_cache_account(id) ON DELETE CASCADE,
      search_key TEXT NOT NULL UNIQUE CHECK (length(search_key) = 16 AND search_key NOT GLOB '*[^0-9a-f]*'),
      search_type TEXT NOT NULL CHECK (search_type IN ('code', 'code-public', 'repo', 'repo-count')),
      page_result_count INTEGER NOT NULL CHECK (page_result_count >= 0),
      gh_total_count INTEGER CHECK (gh_total_count >= 0),
      has_more_pages BOOLEAN NOT NULL CHECK (has_more_pages IN (0, 1)),
      gh_incomplete BOOLEAN NOT NULL CHECK (gh_incomplete IN (0, 1)),
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
    );

    CREATE INDEX idx_gh_searches_account_id ON gh_searches(account_id);
    CREATE INDEX idx_gh_searches_updated_at ON gh_searches(updated_at);

    CREATE TABLE gh_repositories (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES gh_cache_account(id) ON DELETE CASCADE,
      gh_repo_id INTEGER NOT NULL UNIQUE,
      owner_username TEXT NOT NULL,
      repo_name TEXT NOT NULL,
      full_name TEXT GENERATED ALWAYS AS (owner_username || '/' || repo_name) VIRTUAL,
      description TEXT,
      owner_avatar_url TEXT,
      visibility TEXT CHECK (visibility IN ('public', 'private', 'internal')),
      is_private BOOLEAN NOT NULL CHECK (is_private IN (0, 1)),
      is_archived BOOLEAN NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      default_branch TEXT,
      file_tree_etag TEXT,
      file_tree_checked_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      CHECK (visibility IS NOT 'public' OR is_private = 0)
    );

    CREATE INDEX idx_gh_repositories_account_id ON gh_repositories(account_id);
    CREATE INDEX idx_gh_repositories_full_name ON gh_repositories(full_name COLLATE NOCASE);
    CREATE INDEX idx_gh_repositories_updated_at ON gh_repositories(updated_at);

    CREATE TABLE gh_manifest_names (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES gh_cache_account(id) ON DELETE CASCADE,
      manifest_blob_sha TEXT NOT NULL UNIQUE CHECK (length(manifest_blob_sha) = 40 AND manifest_blob_sha NOT GLOB '*[^0-9a-f]*'),
      collection_name TEXT,
      name_source TEXT NOT NULL DEFAULT 'unread' CHECK (name_source IN ('unread', 'snippet', 'file')),
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      CHECK (name_source <> 'unread' OR collection_name IS NULL)
    );

    CREATE INDEX idx_gh_manifest_names_account_id ON gh_manifest_names(account_id);
    CREATE INDEX idx_gh_manifest_names_updated_at ON gh_manifest_names(updated_at);

    CREATE TABLE gh_collections (
      id INTEGER PRIMARY KEY,
      repository_id INTEGER NOT NULL REFERENCES gh_repositories(id) ON DELETE CASCADE,
      manifest_name_id INTEGER REFERENCES gh_manifest_names(id) ON DELETE SET NULL,
      folder_path TEXT NOT NULL,
      manifest_path TEXT NOT NULL,
      manifest_format TEXT NOT NULL CHECK (manifest_format IN ('bruno', 'opencollection')),
      request_count INTEGER CHECK (request_count >= 0),
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      UNIQUE (repository_id, folder_path)
    );

    CREATE INDEX idx_gh_collections_manifest_name_id ON gh_collections(manifest_name_id);
    CREATE INDEX idx_gh_collections_updated_at ON gh_collections(updated_at);

    CREATE TABLE gh_search_results (
      id INTEGER PRIMARY KEY,
      search_id INTEGER NOT NULL REFERENCES gh_searches(id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK (position >= 0),
      repository_id INTEGER REFERENCES gh_repositories(id) ON DELETE CASCADE,
      collection_id INTEGER REFERENCES gh_collections(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
      UNIQUE (search_id, position),
      CHECK ((repository_id IS NULL) <> (collection_id IS NULL))
    );

    CREATE INDEX idx_gh_search_results_repository_id ON gh_search_results(repository_id);
    CREATE INDEX idx_gh_search_results_collection_id ON gh_search_results(collection_id);
  `;
};

export const down = (): string => {
  return `
    PRAGMA secure_delete = ON;
    DROP TABLE IF EXISTS gh_search_results;
    DROP TABLE IF EXISTS gh_collections;
    DROP TABLE IF EXISTS gh_manifest_names;
    DROP TABLE IF EXISTS gh_repositories;
    DROP TABLE IF EXISTS gh_searches;
    DROP TABLE IF EXISTS gh_cache_account;
    PRAGMA secure_delete = OFF;
  `;
};
