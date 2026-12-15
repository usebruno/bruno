-- name: insert_runner_entry :exec
INSERT INTO runner_entries (request_log_id, workspace_uid, collection_uid, item_uid, iteration_index, created_at, updated_at)
VALUES (@request_log_id, @workspace_uid, @collection_uid, @item_uid, @iteration_index, @created_at, @created_at)
ON CONFLICT (request_log_id) DO NOTHING;

-- name: delete_collection_runner_entries :many
DELETE FROM runner_entries WHERE collection_uid = @collection_uid
RETURNING request_log_id AS requestLogId;

-- name: delete_workspace_runner_entries :many
DELETE FROM runner_entries WHERE workspace_uid = @workspace_uid
RETURNING request_log_id AS requestLogId;

-- name: delete_all_runner_entries :many
DELETE FROM runner_entries
RETURNING request_log_id AS requestLogId;

-- name: list_runner_entries :many
SELECT
  request_logs.request_uid AS requestUid,
  runner_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  request_logs.tests,
  request_logs.assertions,
  runner_entries.created_at AS createdAt
FROM runner_entries
JOIN request_logs ON request_logs.id = runner_entries.request_log_id
WHERE runner_entries.collection_uid = @collection_uid
  AND runner_entries.iteration_index = @iteration_index
  AND runner_entries.workspace_uid = @workspace_uid
ORDER BY runner_entries.created_at, runner_entries.id
LIMIT @limit OFFSET @offset;

-- name: get_runner_entry :one
SELECT
  request_logs.request_uid AS requestUid,
  runner_entries.item_uid AS itemUid,
  request_logs.request_method AS method,
  request_logs.request_url AS url,
  request_logs.response_status AS status,
  request_logs.response_status_text AS statusText,
  request_logs.response_size AS size,
  request_logs.round_trip_ms AS duration,
  request_logs.tests,
  request_logs.assertions,
  runner_entries.created_at AS createdAt
FROM request_logs
JOIN runner_entries ON runner_entries.request_log_id = request_logs.id
WHERE request_logs.request_uid = @request_uid
  AND runner_entries.collection_uid = @collection_uid
  AND runner_entries.iteration_index = @iteration_index
  AND runner_entries.workspace_uid = @workspace_uid;
