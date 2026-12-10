-- name: insert_timeline_entry :exec
INSERT INTO timeline_entries (request_uid, workspace_uid, collection_uid, item_uid, created_at, updated_at)
VALUES (@request_uid, @workspace_uid, @collection_uid, @item_uid, @created_at, @created_at)
ON CONFLICT (request_uid) DO NOTHING;

-- name: list_timeline_entries :many
SELECT
  timeline_entries.request_uid AS requestUid,
  timeline_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  timeline_entries.created_at AS createdAt
FROM timeline_entries
JOIN request_logs ON request_logs.request_uid = timeline_entries.request_uid
WHERE timeline_entries.collection_uid = @collection_uid AND timeline_entries.item_uid = @item_uid
ORDER BY timeline_entries.created_at DESC, timeline_entries.rowid DESC
LIMIT @limit OFFSET @offset;

-- name: delete_item_timeline_entries :many
DELETE FROM timeline_entries WHERE collection_uid = @collection_uid AND item_uid = @item_uid
RETURNING request_uid AS requestUid;

-- name: delete_workspace_timeline_entries :many
DELETE FROM timeline_entries WHERE workspace_uid = @workspace_uid
RETURNING request_uid AS requestUid;

-- name: delete_all_timeline_entries :many
DELETE FROM timeline_entries
RETURNING request_uid AS requestUid;
