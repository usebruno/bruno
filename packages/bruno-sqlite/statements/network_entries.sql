-- name: insert_network_entry :exec
INSERT INTO network_entries (request_log_id, workspace_uid, collection_uid, item_uid, created_at, updated_at)
VALUES (@request_log_id, @workspace_uid, @collection_uid, @item_uid, @created_at, @created_at)
ON CONFLICT (request_log_id) DO NOTHING;

-- name: list_network_entries :many
SELECT
  request_logs.request_uid AS requestUid,
  network_entries.collection_uid AS collectionUid,
  network_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  network_entries.created_at AS createdAt,
  network_entries.id AS entryId
FROM network_entries
JOIN request_logs ON request_logs.id = network_entries.request_log_id
WHERE COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') IN (SELECT value FROM json_each(@methods))
ORDER BY network_entries.created_at DESC, network_entries.id DESC
LIMIT @limit OFFSET @offset;

-- name: count_network_entries_by_method :many
SELECT
  COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') AS method,
  COUNT(*) AS count
FROM network_entries
JOIN request_logs ON request_logs.id = network_entries.request_log_id
GROUP BY method;

-- name: get_network_entry :one
SELECT
  request_logs.request_uid AS requestUid,
  network_entries.collection_uid AS collectionUid,
  network_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  network_entries.created_at AS createdAt,
  network_entries.id AS entryId
FROM request_logs
JOIN network_entries ON network_entries.request_log_id = request_logs.id
WHERE request_logs.request_uid = @request_uid
  AND COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') IN (SELECT value FROM json_each(@methods));

-- name: delete_workspace_network_entries :many
DELETE FROM network_entries WHERE workspace_uid = @workspace_uid
RETURNING request_log_id AS requestLogId;

-- name: delete_all_network_entries :many
DELETE FROM network_entries
RETURNING request_log_id AS requestLogId;
