-- name: insert_network_entry :exec
INSERT INTO network_entries (request_uid, workspace_uid, collection_uid, item_uid, created_at, updated_at)
VALUES (@request_uid, @workspace_uid, @collection_uid, @item_uid, @created_at, @created_at)
ON CONFLICT (request_uid) DO NOTHING;

-- name: list_network_entries :many
SELECT
  network_entries.request_uid AS requestUid,
  network_entries.collection_uid AS collectionUid,
  network_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  network_entries.created_at AS createdAt
FROM network_entries
JOIN request_logs ON request_logs.request_uid = network_entries.request_uid
ORDER BY network_entries.created_at DESC, network_entries.rowid DESC
LIMIT @limit OFFSET @offset;

-- name: delete_workspace_network_entries :many
DELETE FROM network_entries WHERE workspace_uid = @workspace_uid
RETURNING request_uid AS requestUid;

-- name: delete_all_network_entries :many
DELETE FROM network_entries
RETURNING request_uid AS requestUid;
