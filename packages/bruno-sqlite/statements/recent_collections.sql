-- name: list_recent_collections :many
SELECT path, name, updated_at AS updatedAt, last_event AS lastEvent
FROM recent_collections
ORDER BY updated_at DESC
LIMIT @max_rows;

-- name: get_latest_recent_collection_update :one
SELECT MAX(updated_at) AS updatedAt FROM recent_collections;

-- name: record_recent_collection :exec
INSERT INTO recent_collections (id, path, name, updated_at, last_event)
VALUES (@id, @path, COALESCE(@name, @folder_name), @updated_at, @last_event)
ON CONFLICT (id) DO UPDATE SET
  name = COALESCE(@name, recent_collections.name),
  updated_at = excluded.updated_at,
  last_event = excluded.last_event;

-- name: trim_recent_collections :exec
DELETE FROM recent_collections
WHERE id NOT IN (SELECT id FROM recent_collections ORDER BY updated_at DESC LIMIT @max_rows);

-- name: forget_recent_collection :exec
DELETE FROM recent_collections WHERE id = @id;

-- name: move_recent_collection :exec
UPDATE OR REPLACE recent_collections SET id = @to_id, path = @to_path WHERE id = @from_id;

-- name: rename_recent_collection :exec
UPDATE recent_collections SET name = @name WHERE id = @id AND name <> @name;
