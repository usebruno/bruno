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
