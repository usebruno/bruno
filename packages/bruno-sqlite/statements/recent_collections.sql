-- name: list_recent_collections :many
-- The newest recent collections first, up to the given limit.
SELECT path, name, updated_at AS updatedAt, last_event AS lastEvent
FROM recent_collections
ORDER BY updated_at DESC
LIMIT @max_rows;

-- name: get_newest_recent_collection_time :one
-- The newest updated_at in the table, or null when the table is empty.
SELECT MAX(updated_at) AS updatedAt FROM recent_collections;

-- name: upsert_recent_collection :exec
-- Adds a folder, or updates its time, event and name while keeping the path it was first recorded with.
INSERT INTO recent_collections (id, path, name, updated_at, last_event)
VALUES (@id, @path, COALESCE(@name, @folder_name), @updated_at, @last_event)
ON CONFLICT (id) DO UPDATE SET
  name = COALESCE(@name, recent_collections.name),
  updated_at = excluded.updated_at,
  last_event = excluded.last_event;

-- name: delete_recent_collections_over_limit :exec
-- Deletes every row except the newest ones, up to the given limit.
DELETE FROM recent_collections
WHERE id NOT IN (SELECT id FROM recent_collections ORDER BY updated_at DESC LIMIT @max_rows);

-- name: delete_recent_collection :exec
-- Deletes one folder's row.
DELETE FROM recent_collections WHERE id = @id;

-- name: update_recent_collection_path :exec
-- Points a row at the folder its collection moved to, replacing any row already there.
UPDATE OR REPLACE recent_collections SET id = @to_id, path = @to_path WHERE id = @from_id;

-- name: update_recent_collection_name :exec
-- Changes a row's name, skipping the write when it already has that name.
UPDATE recent_collections SET name = @name WHERE id = @id AND name <> @name;
