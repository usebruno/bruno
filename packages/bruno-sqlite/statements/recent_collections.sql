-- name: list_recent_collections :many
-- The newest recent collections first, by the later of the times they were opened and removed, up to the given limit.
SELECT path, name, opened_at AS openedAt, removed_at AS removedAt
FROM recent_collections
ORDER BY MAX(COALESCE(opened_at, 0), COALESCE(removed_at, 0)) DESC
LIMIT @max_rows;

-- name: get_newest_recent_collection_time :one
-- The latest time any collection was opened or removed, or null when the table is empty.
SELECT MAX(MAX(COALESCE(opened_at, 0), COALESCE(removed_at, 0))) AS newestTime FROM recent_collections;

-- name: upsert_opened_recent_collection :exec
-- Adds a folder, or updates its opened time and name while keeping the path it was first recorded with.
INSERT INTO recent_collections (path_normalized, path, name, opened_at, created_at, updated_at)
VALUES (@path_normalized, @path, COALESCE(@name, @folder_name), @opened_at, @now, @now)
ON CONFLICT (path_normalized) DO UPDATE SET
  name = COALESCE(@name, recent_collections.name),
  opened_at = excluded.opened_at,
  updated_at = excluded.updated_at;

-- name: upsert_removed_recent_collection :exec
-- Adds a folder, or updates its removed time and name while keeping the path it was first recorded with.
INSERT INTO recent_collections (path_normalized, path, name, removed_at, created_at, updated_at)
VALUES (@path_normalized, @path, COALESCE(@name, @folder_name), @removed_at, @now, @now)
ON CONFLICT (path_normalized) DO UPDATE SET
  name = COALESCE(@name, recent_collections.name),
  removed_at = excluded.removed_at,
  updated_at = excluded.updated_at;

-- name: delete_recent_collections_over_limit :exec
DELETE FROM recent_collections
WHERE id NOT IN (
  SELECT id FROM recent_collections
  ORDER BY MAX(COALESCE(opened_at, 0), COALESCE(removed_at, 0)) DESC
  LIMIT @max_rows
);

-- name: delete_recent_collection :exec
DELETE FROM recent_collections WHERE path_normalized = @path_normalized;

-- name: update_recent_collection_path :exec
-- Points a row at the folder its collection moved to, replacing any row already there.
UPDATE OR REPLACE recent_collections
SET path_normalized = @to_path_normalized, path = @to_path, updated_at = @now
WHERE path_normalized = @from_path_normalized;

-- name: update_recent_collection_name :exec
-- Changes a row's name, skipping the write when it already has that name.
UPDATE recent_collections SET name = @name, updated_at = @now WHERE path_normalized = @path_normalized AND name <> @name;
