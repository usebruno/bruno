-- name: list_local_collections :many
SELECT path, name, modified_at AS mtime
FROM local_collections
ORDER BY id
LIMIT @max_rows;

-- name: get_newest_local_collection_update :one
SELECT MAX(updated_at) AS newestUpdate FROM local_collections;

-- name: upsert_local_collection :exec
INSERT INTO local_collections (path_normalized, path, name, modified_at, created_at, updated_at)
VALUES (@path_normalized, @path, @name, @modified_at, @now, @now)
ON CONFLICT (path_normalized) DO UPDATE SET
  path = excluded.path,
  name = excluded.name,
  modified_at = excluded.modified_at,
  updated_at = excluded.updated_at;

-- name: delete_local_collections_updated_before :exec
DELETE FROM local_collections WHERE updated_at < @updated_before;

-- name: delete_local_collection :exec
DELETE FROM local_collections WHERE path_normalized = @path_normalized;

-- name: update_local_collection_name :exec
UPDATE local_collections SET name = @name, updated_at = @now WHERE path_normalized = @path_normalized;
