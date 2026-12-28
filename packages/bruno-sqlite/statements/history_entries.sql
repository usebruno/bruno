-- name: insert_history_entry :exec
INSERT INTO history_entries (request_log_id, workspace_uid, collection_uid, item_uid, item_name, item_path, created_at, updated_at)
VALUES (@request_log_id, @workspace_uid, @collection_uid, @item_uid, @item_name, @item_path, @created_at, @created_at)
ON CONFLICT (request_log_id) DO NOTHING;

-- name: list_history_entries :many
SELECT
  request_logs.request_uid AS requestUid,
  history_entries.collection_uid AS collectionUid,
  request_logs.protocol,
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
  AND (@search IS NULL OR request_logs.request_url LIKE @search ESCAPE '\' OR history_entries.item_name LIKE @search ESCAPE '\')
  AND (json_array_length(@methods) = 0 OR COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') IN (SELECT value FROM json_each(@methods)))
  AND (json_array_length(@protocols) = 0 OR request_logs.protocol IN (SELECT value FROM json_each(@protocols)))
  AND (json_array_length(@statuses) = 0
    OR (CASE WHEN request_logs.response_status IS NULL THEN 'none' ELSE (request_logs.response_status / 100) || 'xx' END) IN (SELECT value FROM json_each(@statuses)))
  AND (json_array_length(@collection_uids) = 0 OR history_entries.collection_uid IN (SELECT value FROM json_each(@collection_uids)))
  AND (@created_from IS NULL OR history_entries.created_at >= @created_from)
  AND (@created_to IS NULL OR history_entries.created_at < @created_to)
  AND (history_entries.created_at, history_entries.id) < (@before_created_at, @before_entry_id)
ORDER BY history_entries.created_at DESC, history_entries.id DESC
LIMIT @limit;

-- name: list_newer_history_entries :many
SELECT
  request_logs.request_uid AS requestUid,
  history_entries.collection_uid AS collectionUid,
  request_logs.protocol,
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
  AND (@search IS NULL OR request_logs.request_url LIKE @search ESCAPE '\' OR history_entries.item_name LIKE @search ESCAPE '\')
  AND (json_array_length(@methods) = 0 OR COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') IN (SELECT value FROM json_each(@methods)))
  AND (json_array_length(@protocols) = 0 OR request_logs.protocol IN (SELECT value FROM json_each(@protocols)))
  AND (json_array_length(@statuses) = 0
    OR (CASE WHEN request_logs.response_status IS NULL THEN 'none' ELSE (request_logs.response_status / 100) || 'xx' END) IN (SELECT value FROM json_each(@statuses)))
  AND (json_array_length(@collection_uids) = 0 OR history_entries.collection_uid IN (SELECT value FROM json_each(@collection_uids)))
  AND (@created_from IS NULL OR history_entries.created_at >= @created_from)
  AND (@created_to IS NULL OR history_entries.created_at < @created_to)
  AND (history_entries.created_at, history_entries.id) > (@after_created_at, @after_entry_id)
ORDER BY history_entries.created_at ASC, history_entries.id ASC
LIMIT @limit;

-- name: get_history_entry :one
SELECT
  request_logs.request_uid AS requestUid,
  history_entries.collection_uid AS collectionUid,
  request_logs.protocol,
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
  AND history_entries.workspace_uid = @workspace_uid
  AND (@search IS NULL OR request_logs.request_url LIKE @search ESCAPE '\' OR history_entries.item_name LIKE @search ESCAPE '\')
  AND (json_array_length(@methods) = 0 OR COALESCE(NULLIF(UPPER(request_logs.request_method), ''), 'GET') IN (SELECT value FROM json_each(@methods)))
  AND (json_array_length(@protocols) = 0 OR request_logs.protocol IN (SELECT value FROM json_each(@protocols)))
  AND (json_array_length(@statuses) = 0
    OR (CASE WHEN request_logs.response_status IS NULL THEN 'none' ELSE (request_logs.response_status / 100) || 'xx' END) IN (SELECT value FROM json_each(@statuses)))
  AND (json_array_length(@collection_uids) = 0 OR history_entries.collection_uid IN (SELECT value FROM json_each(@collection_uids)))
  AND (@created_from IS NULL OR history_entries.created_at >= @created_from)
  AND (@created_to IS NULL OR history_entries.created_at < @created_to);

-- name: delete_workspace_history_entries :many
DELETE FROM history_entries WHERE workspace_uid = @workspace_uid
RETURNING request_log_id AS requestLogId;
