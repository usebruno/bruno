-- name: insert_history_entry :exec
INSERT INTO history_entries (request_log_id, workspace_uid, collection_uid, item_uid, item_name, item_path, created_at, updated_at)
VALUES (@request_log_id, @workspace_uid, @collection_uid, @item_uid, @item_name, @item_path, @created_at, @created_at)
ON CONFLICT (request_log_id) DO NOTHING;

-- name: list_history_entries :many
SELECT
  request_logs.request_uid AS requestUid,
  history_entries.collection_uid AS collectionUid,
  history_entries.item_uid AS itemUid,
  history_entries.item_name AS itemName,
  history_entries.item_path AS itemPath,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  history_entries.created_at AS createdAt,
  history_entries.id AS entryId
FROM history_entries
JOIN request_logs ON request_logs.id = history_entries.request_log_id
WHERE history_entries.workspace_uid = @workspace_uid
ORDER BY history_entries.created_at DESC, history_entries.id DESC
LIMIT @limit OFFSET @offset;

-- name: get_history_entry :one
SELECT
  request_logs.request_uid AS requestUid,
  history_entries.collection_uid AS collectionUid,
  history_entries.item_uid AS itemUid,
  history_entries.item_name AS itemName,
  history_entries.item_path AS itemPath,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  history_entries.created_at AS createdAt,
  history_entries.id AS entryId
FROM request_logs
JOIN history_entries ON history_entries.request_log_id = request_logs.id
WHERE request_logs.request_uid = @request_uid
  AND history_entries.workspace_uid = @workspace_uid;

-- name: delete_workspace_history_entries :many
DELETE FROM history_entries WHERE workspace_uid = @workspace_uid
RETURNING request_log_id AS requestLogId;
